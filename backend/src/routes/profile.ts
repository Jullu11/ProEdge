import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { queryOne, execute } from '../lib/db'
import { UserProfile } from '../types'

const router = Router()

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asBoolean(value: unknown): boolean {
  return value === true
}

// GET /api/profile
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const profile = await queryOne<Record<string, unknown>>(
      `SELECT
        p.profile_id,
        p.user_id,
        p.name,
        p.study_status,
        p.hours_per_day,
        p.study_load,
        p.target_score,
        p.baseline_score,
        TO_CHAR(p.exam_date, 'YYYY-MM-DD') AS exam_date,
        p.resources,
        p.anki_decks,
        p.weak_sections,
        p.study_days,
        p.journal_entries,
        p.study_day_todos,
        p.onboarding_complete,
        p.baseline_unknown,
        p.anki_status,
        p.weak_sections_unknown,
        p.resources_undecided,
        p.preferred_study_start_min,
        p.preferred_study_end_min,
        p.study_calendar_events,
        p.resource_other_detail,
        p.updated_at
      FROM profiles p
      WHERE p.user_id = $1
      ORDER BY p.updated_at DESC
      LIMIT 1`,
      [userId]
    )

    if (!profile) {
      return res.status(404).json({ error: 'Profile not found' })
    }

    return res.json({ profile: normalizeProfile(profile) })
  } catch (err) {
    console.error('GET /profile error:', err)
    return res.status(500).json({ error: 'Failed to fetch profile' })
  }
})

// POST /api/profile  — upsert
router.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const body = req.body as Partial<UserProfile> & {
      journalEntries?: unknown
      studyDayTodos?: unknown
      onboardingComplete?: unknown
      baselineUnknown?: unknown
      ankiStatus?: unknown
      weakSectionsUnknown?: unknown
      resourcesUndecided?: unknown
      preferredStudyStartMin?: unknown
      preferredStudyEndMin?: unknown
      studyCalendarEvents?: unknown
      resourceOtherDetail?: unknown
    }

    await execute(
      `INSERT INTO users (user_id, email)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET
         email = COALESCE(EXCLUDED.email, users.email),
         updated_at = NOW()`,
      [userId, body.email ?? null]
    )

    const baselineUnknown = asBoolean(body.baselineUnknown)
    await execute(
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
         $15, $16, $17, $18, $19, $20, $21, $22::jsonb, $23)
      ON CONFLICT (user_id) DO UPDATE SET
        name           = EXCLUDED.name,
        study_status   = EXCLUDED.study_status,
        hours_per_day  = EXCLUDED.hours_per_day,
        study_load     = EXCLUDED.study_load,
        target_score   = EXCLUDED.target_score,
        baseline_score = EXCLUDED.baseline_score,
        exam_date      = EXCLUDED.exam_date,
        resources      = EXCLUDED.resources,
        anki_decks     = EXCLUDED.anki_decks,
        weak_sections  = EXCLUDED.weak_sections,
        study_days     = EXCLUDED.study_days,
        journal_entries = EXCLUDED.journal_entries,
        study_day_todos = EXCLUDED.study_day_todos,
        onboarding_complete = profiles.onboarding_complete OR EXCLUDED.onboarding_complete,
        baseline_unknown = EXCLUDED.baseline_unknown,
        anki_status = EXCLUDED.anki_status,
        weak_sections_unknown = EXCLUDED.weak_sections_unknown,
        resources_undecided = EXCLUDED.resources_undecided,
        preferred_study_start_min = EXCLUDED.preferred_study_start_min,
        preferred_study_end_min = EXCLUDED.preferred_study_end_min,
        study_calendar_events = EXCLUDED.study_calendar_events,
        resource_other_detail = EXCLUDED.resource_other_detail,
        updated_at     = NOW()`,
      [
        userId,
        body.name ?? null,
        body.studyStatus ?? null,
        body.hoursPerDay ?? null,
        body.studyLoad ?? null,
        body.targetScore ?? null,
        baselineUnknown ? null : (body.baselineScore ?? null),
        body.examDate || null,
        JSON.stringify(body.resources ?? []),
        JSON.stringify(body.ankiDecks ?? []),
        JSON.stringify(body.weakSections ?? []),
        JSON.stringify(body.studyDays ?? []),
        JSON.stringify(Array.isArray(body.journalEntries) ? body.journalEntries : []),
        JSON.stringify(Array.isArray(body.studyDayTodos) ? body.studyDayTodos : []),
        asBoolean(body.onboardingComplete),
        baselineUnknown,
        typeof body.ankiStatus === 'string' ? body.ankiStatus : 'selected',
        asBoolean(body.weakSectionsUnknown),
        asBoolean(body.resourcesUndecided),
        asNumber(body.preferredStudyStartMin),
        asNumber(body.preferredStudyEndMin),
        JSON.stringify(Array.isArray(body.studyCalendarEvents) ? body.studyCalendarEvents : []),
        typeof body.resourceOtherDetail === 'string' ? body.resourceOtherDetail : '',
      ]
    )

    return res.status(200).json({ message: 'Profile saved' })
  } catch (err) {
    console.error('POST /profile error:', err)
    return res.status(500).json({ error: 'Failed to save profile' })
  }
})

function normalizeProfile(row: Record<string, unknown>): Record<string, unknown> {
  const baselineUnknown = asBoolean(row.baseline_unknown) || row.baseline_score == null
  return {
    profileId: row.profile_id,
    userId: row.user_id,
    name: row.name,
    studyStatus: row.study_status,
    hoursPerDay: asNumber(row.hours_per_day),
    studyLoad: row.study_load,
    targetScore: asNumber(row.target_score),
    baselineScore: baselineUnknown ? null : asNumber(row.baseline_score),
    baselineUnknown,
    examDate: row.exam_date,
    resources: asArray(row.resources),
    ankiDecks: asArray(row.anki_decks),
    weakSections: asArray(row.weak_sections),
    studyDays: asArray(row.study_days),
    journalEntries: asArray(row.journal_entries),
    studyDayTodos: asArray(row.study_day_todos),
    onboardingComplete: asBoolean(row.onboarding_complete),
    ankiStatus: typeof row.anki_status === 'string' ? row.anki_status : 'selected',
    weakSectionsUnknown: asBoolean(row.weak_sections_unknown),
    resourcesUndecided: asBoolean(row.resources_undecided),
    preferredStudyStartMin: asNumber(row.preferred_study_start_min),
    preferredStudyEndMin: asNumber(row.preferred_study_end_min),
    studyCalendarEvents: asArray(row.study_calendar_events),
    resourceOtherDetail:
      typeof row.resource_other_detail === 'string' ? row.resource_other_detail : '',
    updatedAt: row.updated_at,
  }
}

export default router
