import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { execute, queryOne, withTransaction } from '../lib/db'
import { validateCompletedOnboarding } from '../lib/onboardingValidation'

const router = Router()

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asBoolean(value: unknown): boolean {
  return value === true
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

async function profileIsComplete(userId: string): Promise<boolean> {
  const row = await queryOne<{ onboarding_complete: boolean }>(
    `SELECT onboarding_complete FROM profiles WHERE user_id = $1 LIMIT 1`,
    [userId],
  )
  return Boolean(row?.onboarding_complete)
}

router.get('/draft', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const draft = await queryOne<{
      current_step: number
      revision: number
      payload: unknown
      completed: boolean
      updated_at: string
    }>(
      `SELECT current_step, revision, payload, completed, updated_at
       FROM onboarding_drafts
       WHERE user_id = $1`,
      [userId],
    )
    if (!draft || draft.completed) {
      return res.json({ draft: null })
    }
    return res.json({
      draft: {
        currentStep: draft.current_step,
        revision: draft.revision,
        payload: draft.payload ?? {},
        updatedAt: draft.updated_at,
      },
    })
  } catch (err) {
    console.error('GET /onboarding/draft error:', err)
    return res.status(500).json({ error: 'Failed to load onboarding draft' })
  }
})

router.put('/draft', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    if (await profileIsComplete(userId)) {
      await execute(`DELETE FROM onboarding_drafts WHERE user_id = $1`, [userId])
      return res.json({ ignored: true, reason: 'already_complete' })
    }

    const revision = asNumber(req.body?.revision)
    const currentStep = asNumber(req.body?.currentStep) ?? 0
    const payload = req.body?.payload && typeof req.body.payload === 'object'
      ? req.body.payload
      : {}
    if (revision == null || revision < 1) {
      return res.status(400).json({ error: 'Draft revision is required' })
    }

    const saved = await queryOne<{ revision: number; current_step: number }>(
      `INSERT INTO onboarding_drafts (user_id, current_step, revision, payload, completed, updated_at)
       SELECT $1::varchar, $2::integer, $3::integer, $4::jsonb, FALSE, NOW()
       WHERE NOT EXISTS (
         SELECT 1 FROM profiles
         WHERE user_id = $1::varchar AND onboarding_complete = TRUE
       )
       ON CONFLICT (user_id) DO UPDATE SET
         current_step = CASE
           WHEN onboarding_drafts.revision < EXCLUDED.revision THEN EXCLUDED.current_step
           ELSE onboarding_drafts.current_step
         END,
         payload = CASE
           WHEN onboarding_drafts.revision < EXCLUDED.revision THEN EXCLUDED.payload
           ELSE onboarding_drafts.payload
         END,
         revision = GREATEST(onboarding_drafts.revision, EXCLUDED.revision),
         completed = FALSE,
         updated_at = CASE
           WHEN onboarding_drafts.revision < EXCLUDED.revision THEN NOW()
           ELSE onboarding_drafts.updated_at
         END
       WHERE onboarding_drafts.completed = FALSE
         AND NOT EXISTS (
           SELECT 1 FROM profiles
           WHERE user_id = $1::varchar AND onboarding_complete = TRUE
         )
       RETURNING revision, current_step`,
      [userId, Math.max(0, Math.min(4, Math.round(currentStep))), revision, JSON.stringify(payload)],
    )

    if (!saved) {
      return res.json({ ignored: true, reason: 'stale_or_complete' })
    }
    return res.json({
      saved: true,
      revision: saved.revision,
      currentStep: saved.current_step,
    })
  } catch (err) {
    console.error('PUT /onboarding/draft error:', err)
    return res.status(500).json({ error: 'Failed to save onboarding draft' })
  }
})

router.delete('/draft', requireAuth, async (req: Request, res: Response) => {
  try {
    await execute(`DELETE FROM onboarding_drafts WHERE user_id = $1`, [getUserId(req)])
    return res.json({ ok: true })
  } catch (err) {
    console.error('DELETE /onboarding/draft error:', err)
    return res.status(500).json({ error: 'Failed to clear onboarding draft' })
  }
})

router.post('/complete', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const body = req.body ?? {}
    const issues = validateCompletedOnboarding(body)
    if (issues.length > 0) {
      return res.status(400).json({ error: 'Onboarding is incomplete', issues })
    }

    const baselineUnknown = asBoolean(body.baselineUnknown)
    const baselineScore = baselineUnknown ? null : asNumber(body.baselineScore)
    const ankiStatus = asString(body.ankiStatus) || (asArray(body.ankiDecks).length > 0 ? 'selected' : 'undecided')

    const result = await withTransaction(async (tx) => {
      const existing = await tx.queryOne<{ onboarding_complete: boolean }>(
        `SELECT onboarding_complete FROM profiles WHERE user_id = $1 LIMIT 1`,
        [userId],
      )

      await tx.execute(
        `INSERT INTO users (user_id, email)
         VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET
           email = COALESCE(EXCLUDED.email, users.email),
           updated_at = NOW()`,
        [userId, body.email ?? null],
      )

      await tx.execute(
        `INSERT INTO profiles
          (user_id, name, study_status, hours_per_day, study_load,
           target_score, baseline_score, exam_date,
           resources, anki_decks, weak_sections, study_days,
           journal_entries, study_day_todos,
           onboarding_complete, baseline_unknown, anki_status,
           weak_sections_unknown, resources_undecided,
           preferred_study_start_min, preferred_study_end_min,
           study_calendar_events, resource_other_detail)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8::date,
           $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb,
           $13::jsonb, $14::jsonb,
           TRUE, $15, $16, $17, $18, $19, $20, $21::jsonb, $22)
        ON CONFLICT (user_id) DO UPDATE SET
          name = EXCLUDED.name,
          study_status = EXCLUDED.study_status,
          hours_per_day = EXCLUDED.hours_per_day,
          study_load = EXCLUDED.study_load,
          target_score = EXCLUDED.target_score,
          baseline_score = EXCLUDED.baseline_score,
          exam_date = EXCLUDED.exam_date,
          resources = EXCLUDED.resources,
          anki_decks = EXCLUDED.anki_decks,
          weak_sections = EXCLUDED.weak_sections,
          study_days = EXCLUDED.study_days,
          journal_entries = EXCLUDED.journal_entries,
          study_day_todos = EXCLUDED.study_day_todos,
          onboarding_complete = TRUE,
          baseline_unknown = EXCLUDED.baseline_unknown,
          anki_status = EXCLUDED.anki_status,
          weak_sections_unknown = EXCLUDED.weak_sections_unknown,
          resources_undecided = EXCLUDED.resources_undecided,
          preferred_study_start_min = EXCLUDED.preferred_study_start_min,
          preferred_study_end_min = EXCLUDED.preferred_study_end_min,
          study_calendar_events = EXCLUDED.study_calendar_events,
          resource_other_detail = EXCLUDED.resource_other_detail,
          updated_at = NOW()`,
        [
          userId,
          asString(body.name) || null,
          asString(body.studyStatus) || null,
          asNumber(body.hoursPerDay),
          asString(body.studyLoad) || null,
          asNumber(body.targetScore),
          baselineScore,
          asString(body.examDate) || null,
          JSON.stringify(asArray(body.resources)),
          JSON.stringify(asArray(body.ankiDecks)),
          JSON.stringify(asArray(body.weakSections)),
          JSON.stringify(asArray(body.studyDays)),
          JSON.stringify(asArray(body.journalEntries)),
          JSON.stringify(asArray(body.studyDayTodos)),
          baselineUnknown,
          ankiStatus,
          asBoolean(body.weakSectionsUnknown),
          asBoolean(body.resourcesUndecided),
          asNumber(body.preferredStudyStartMin) ?? 8 * 60,
          asNumber(body.preferredStudyEndMin) ?? 22 * 60,
          JSON.stringify(asArray(body.studyCalendarEvents)),
          asString(body.resourceOtherDetail),
        ],
      )

      await tx.execute(`DELETE FROM onboarding_drafts WHERE user_id = $1`, [userId])
      return { alreadyComplete: Boolean(existing?.onboarding_complete) }
    })

    return res.json({ message: 'Onboarding completed', alreadyComplete: result.alreadyComplete })
  } catch (err) {
    console.error('POST /onboarding/complete error:', err)
    return res.status(500).json({ error: 'Failed to save completed onboarding' })
  }
})

export default router
