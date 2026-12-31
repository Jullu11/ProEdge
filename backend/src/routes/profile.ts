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
    }

    await execute(
      `INSERT INTO users (user_id, email)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET
         email = COALESCE(EXCLUDED.email, users.email),
         updated_at = NOW()`,
      [userId, body.email ?? null]
    )

    await execute(
      `INSERT INTO profiles
        (user_id, name, study_status, hours_per_day, study_load,
         target_score, baseline_score, exam_date,
         resources, anki_decks, weak_sections, study_days,
         journal_entries, study_day_todos)
      VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8::date,
         $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb,
         $13::jsonb, $14::jsonb)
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
        updated_at     = NOW()`,
      [
        userId,
        body.name ?? null,
        body.studyStatus ?? null,
        body.hoursPerDay ?? null,
        body.studyLoad ?? null,
        body.targetScore ?? null,
        body.baselineScore ?? null,
        body.examDate || null,
        JSON.stringify(body.resources ?? []),
        JSON.stringify(body.ankiDecks ?? []),
        JSON.stringify(body.weakSections ?? []),
        JSON.stringify(body.studyDays ?? []),
        JSON.stringify(Array.isArray(body.journalEntries) ? body.journalEntries : []),
        JSON.stringify(Array.isArray(body.studyDayTodos) ? body.studyDayTodos : []),
      ]
    )

    return res.status(200).json({ message: 'Profile saved' })
  } catch (err) {
    console.error('POST /profile error:', err)
    return res.status(500).json({ error: 'Failed to save profile' })
  }
})

function normalizeProfile(row: Record<string, unknown>): Record<string, unknown> {
  return {
    profileId: row.profile_id,
    userId: row.user_id,
    name: row.name,
    studyStatus: row.study_status,
    hoursPerDay: asNumber(row.hours_per_day),
    studyLoad: row.study_load,
    targetScore: asNumber(row.target_score),
    baselineScore: asNumber(row.baseline_score),
    examDate: row.exam_date,
    resources: asArray(row.resources),
    ankiDecks: asArray(row.anki_decks),
    weakSections: asArray(row.weak_sections),
    studyDays: asArray(row.study_days),
    journalEntries: asArray(row.journal_entries),
    studyDayTodos: asArray(row.study_day_todos),
    updatedAt: row.updated_at,
  }
}

export default router
