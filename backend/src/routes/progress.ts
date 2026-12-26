import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { query, queryOne, execute } from '../lib/db'
import { ProgressLog } from '../types'

const router = Router()

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// POST /api/progress — log a study session
router.post('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const body = req.body as Partial<ProgressLog>

    if (!body.hoursStudied || body.hoursStudied <= 0) {
      return res.status(400).json({ error: 'hoursStudied must be a positive number' })
    }

    const logDate = body.logDate ?? new Date().toISOString().split('T')[0]

    await execute(
      `INSERT INTO users (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    )

    await execute(
      `INSERT INTO progress_logs
        (user_id, log_date, hours_studied, topics_covered,
         anki_cards_reviewed, notes, mood)
      VALUES
        ($1, $2::date, $3, $4::jsonb, $5, $6, $7)`,
      [
        userId,
        logDate,
        body.hoursStudied,
        JSON.stringify(body.topicsCovered ?? []),
        body.ankiCardsReviewed ?? 0,
        body.notes ?? null,
        body.mood ?? 'good',
      ]
    )

    return res.status(201).json({ message: 'Progress logged' })
  } catch (err) {
    console.error('POST /progress error:', err)
    return res.status(500).json({ error: 'Failed to log progress' })
  }
})

// GET /api/progress
router.get('/', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const limit = Math.min(parseInt(req.query.limit as string) || 30, 90)
    const offset = parseInt(req.query.offset as string) || 0

    const rows = await query<Record<string, unknown>>(
      `SELECT
        log_id,
        TO_CHAR(log_date, 'YYYY-MM-DD') AS log_date,
        hours_studied,
        topics_covered,
        anki_cards_reviewed,
        notes,
        mood,
        created_at
      FROM progress_logs
      WHERE user_id = $1
      ORDER BY log_date DESC
      LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    )

    const total = await queryOne<{ total: string | number }>(
      `SELECT COUNT(*) AS total FROM progress_logs WHERE user_id = $1`,
      [userId]
    )

    return res.json({
      logs: rows.map((r) => ({
        logId: r.log_id,
        logDate: r.log_date,
        hoursStudied: asNumber(r.hours_studied),
        topicsCovered: r.topics_covered ?? [],
        ankiCardsReviewed: asNumber(r.anki_cards_reviewed) ?? 0,
        notes: r.notes,
        mood: r.mood,
        createdAt: r.created_at,
      })),
      total: Number(total?.total ?? 0),
      limit,
      offset,
    })
  } catch (err) {
    console.error('GET /progress error:', err)
    return res.status(500).json({ error: 'Failed to fetch progress' })
  }
})

// GET /api/progress/streak
router.get('/streak', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const rows = await query<{ log_date: string }>(
      `SELECT DISTINCT TO_CHAR(log_date, 'YYYY-MM-DD') AS log_date
       FROM progress_logs
       WHERE user_id = $1
       ORDER BY log_date DESC
       LIMIT 365`,
      [userId]
    )

    const dates = rows.map((r) => r.log_date)
    const streak = calculateStreak(dates)

    return res.json({ streak, lastStudyDate: dates[0] ?? null })
  } catch (err) {
    console.error('GET /progress/streak error:', err)
    return res.status(500).json({ error: 'Failed to fetch streak' })
  }
})

function calculateStreak(sortedDates: string[]): number {
  if (sortedDates.length === 0) return 0

  let streak = 0
  let current = new Date()
  current.setHours(0, 0, 0, 0)

  for (const dateStr of sortedDates) {
    const d = new Date(dateStr)
    d.setHours(0, 0, 0, 0)
    const diff = Math.round((current.getTime() - d.getTime()) / (1000 * 60 * 60 * 24))

    if (diff === 0 || diff === 1) {
      streak++
      current = d
    } else {
      break
    }
  }

  return streak
}

export default router
