import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { query, queryOne, execute } from '../lib/db'
import { generateStudyPlan, type CalendarAvailabilityPrompt } from '../lib/gemini'
import { UserProfile } from '../types'

const router = Router()

function asNumber(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function asNullableNumber(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : []
}

function asNumberArray(value: unknown): number[] {
  return Array.isArray(value) ? value.map(Number).filter((n) => Number.isFinite(n)) : []
}

// POST /api/plan/generate
router.post('/generate', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    let profile = req.body.profile as UserProfile | undefined

    if (!profile) {
      const row = await queryOne<Record<string, unknown>>(
        `SELECT
          user_id, name, study_status, hours_per_day, study_load,
          target_score, baseline_score, baseline_unknown,
          TO_CHAR(exam_date, 'YYYY-MM-DD') AS exam_date,
          resources, anki_decks, weak_sections, study_days,
          preferred_study_start_min, preferred_study_end_min
        FROM profiles
        WHERE user_id = $1
        ORDER BY updated_at DESC
        LIMIT 1`,
        [userId]
      )

      if (!row) {
        return res.status(400).json({ error: 'No profile found. Complete onboarding first.' })
      }

      profile = {
        userId,
        name: (row.name as string) ?? '',
        studyStatus: row.study_status as UserProfile['studyStatus'],
        hoursPerDay: asNumber(row.hours_per_day),
        studyLoad: row.study_load as UserProfile['studyLoad'],
        targetScore: asNumber(row.target_score),
        baselineScore: row.baseline_unknown === true ? null : asNullableNumber(row.baseline_score),
        baselineUnknown: row.baseline_unknown === true || row.baseline_score == null,
        examDate: (row.exam_date as string) ?? '',
        resources: asStringArray(row.resources),
        ankiDecks: asStringArray(row.anki_decks),
        weakSections: asStringArray(row.weak_sections),
        studyDays: asNumberArray(row.study_days),
        preferredStudyStartMin: asNullableNumber(row.preferred_study_start_min),
        preferredStudyEndMin: asNullableNumber(row.preferred_study_end_min),
      }
    }

    const calendarAvailability = (req.body?.calendarAvailability ??
      null) as CalendarAvailabilityPrompt | null
    const studyPlan = await generateStudyPlan(profile, calendarAvailability)

    await execute(
      `INSERT INTO users (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    )

    await execute(
      `UPDATE study_plans SET is_active = FALSE WHERE user_id = $1`,
      [userId]
    )

    await execute(
      `INSERT INTO study_plans (user_id, plan_data, is_active)
       VALUES ($1, $2::jsonb, TRUE)`,
      [userId, JSON.stringify(studyPlan)]
    )

    return res.status(201).json({ plan: studyPlan })
  } catch (err) {
    console.error('POST /plan/generate error:', err)
    return res.status(500).json({ error: 'Failed to generate study plan' })
  }
})

// GET /api/plan — fetch active plan
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const row = await queryOne<Record<string, unknown>>(
      `SELECT plan_id, plan_data, generated_at
       FROM study_plans
       WHERE user_id = $1 AND is_active = TRUE
       ORDER BY generated_at DESC
       LIMIT 1`,
      [userId]
    )

    if (!row) {
      return res.status(404).json({ error: 'No active study plan found' })
    }

    return res.json({
      planId: row.plan_id,
      generatedAt: row.generated_at,
      plan: row.plan_data,
    })
  } catch (err) {
    console.error('GET /plan error:', err)
    return res.status(500).json({ error: 'Failed to fetch study plan' })
  }
})

// GET /api/plan/history
router.get('/history', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const rows = await query<Record<string, unknown>>(
      `SELECT plan_id, is_active, generated_at
       FROM study_plans
       WHERE user_id = $1
       ORDER BY generated_at DESC
       LIMIT 10`,
      [userId]
    )

    return res.json({
      plans: rows.map((r) => ({
        planId: r.plan_id,
        isActive: r.is_active,
        generatedAt: r.generated_at,
      })),
    })
  } catch (err) {
    console.error('GET /plan/history error:', err)
    return res.status(500).json({ error: 'Failed to fetch plan history' })
  }
})

export default router
