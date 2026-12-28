import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { execute, query, queryOne } from '../lib/db'
import {
  generateReviewTutorReply,
  type ChatTurn,
  type ReviewTutorInput,
} from '../lib/gemini'

const router = Router()

const ALLOWED_PREFIXES = ['mini_diagnostic:', 'cars_practice:', 'mini_exam:']
const ALLOWED_SOURCES = new Set(['mini_diagnostic', 'cars_practice', 'mini_exam'])

function isAuthorizedQuestionId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    ALLOWED_PREFIXES.some((prefix) => id.startsWith(prefix))
  )
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

async function ensureUser(userId: string): Promise<void> {
  await execute(
    `INSERT INTO users (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  )
}

router.post('/attempts', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const attempt = asRecord(req.body?.attempt)
    if (!attempt || typeof attempt.id !== 'string') {
      return res.status(400).json({ error: 'attempt with id is required' })
    }
    if (typeof attempt.source !== 'string' || !ALLOWED_SOURCES.has(attempt.source)) {
      return res.status(400).json({ error: 'Only authorized ProEdge sources can be stored' })
    }
    const items = Array.isArray(attempt.items) ? attempt.items : []
    for (const raw of items) {
      const item = asRecord(raw)
      if (!item || !isAuthorizedQuestionId(item.sourceQuestionId)) {
        return res.status(400).json({
          error: 'Refusing to store third-party or unauthorized question content',
        })
      }
    }

    await ensureUser(userId)
    await execute(
      `INSERT INTO practice_attempts
        (attempt_id, user_id, source, completed_at, overall_correct, overall_total, payload)
       VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7::jsonb)
       ON CONFLICT (attempt_id) DO NOTHING`,
      [
        attempt.id,
        userId,
        attempt.source,
        attempt.completedAt ?? new Date().toISOString(),
        Number(attempt.overallCorrect ?? 0),
        Number(attempt.overallTotal ?? items.length),
        JSON.stringify(attempt),
      ],
    )

    for (const raw of items) {
      const item = asRecord(raw)
      if (!item || typeof item.id !== 'string') continue
      await execute(
        `INSERT INTO practice_attempt_items
          (item_id, attempt_id, user_id, source_question_id, payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (item_id) DO NOTHING`,
        [
          item.id,
          attempt.id,
          userId,
          item.sourceQuestionId,
          JSON.stringify(item),
        ],
      )
    }

    return res.status(201).json({ ok: true })
  } catch (err) {
    console.error('POST /review/attempts error:', err)
    return res.status(500).json({ error: 'Failed to save review attempt' })
  }
})

router.get('/attempts', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const rows = await query<{ payload: unknown }>(
      `SELECT payload FROM practice_attempts
       WHERE user_id = $1
       ORDER BY completed_at DESC
       LIMIT 50`,
      [userId],
    )
    return res.json({ attempts: rows.map((r) => r.payload) })
  } catch (err) {
    console.error('GET /review/attempts error:', err)
    return res.status(500).json({ error: 'Failed to load review attempts' })
  }
})

router.get('/queue', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const rows = await query<{ payload: unknown }>(
      `SELECT DISTINCT ON (source_question_id) payload
       FROM practice_attempt_items
       WHERE user_id = $1
       ORDER BY source_question_id`,
      [userId],
    )
    return res.json({ items: rows.map((r) => r.payload) })
  } catch (err) {
    console.error('GET /review/queue error:', err)
    return res.status(500).json({ error: 'Failed to load review queue' })
  }
})

router.post('/sessions', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const session = asRecord(req.body?.session)
    if (!session || typeof session.id !== 'string') {
      return res.status(400).json({ error: 'session with id is required' })
    }
    await ensureUser(userId)
    await execute(
      `INSERT INTO review_sessions (session_id, user_id, mode, started_at, payload)
       VALUES ($1, $2, $3, $4::timestamptz, $5::jsonb)
       ON CONFLICT (session_id) DO NOTHING`,
      [
        session.id,
        userId,
        String(session.mode ?? 'blind'),
        session.startedAt ?? new Date().toISOString(),
        JSON.stringify(session),
      ],
    )
    return res.status(201).json({ ok: true })
  } catch (err) {
    console.error('POST /review/sessions error:', err)
    return res.status(500).json({ error: 'Failed to save review session' })
  }
})

router.post('/sessions/:id/items', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const item = asRecord(req.body?.item)
    if (!item || typeof item.id !== 'string') {
      return res.status(400).json({ error: 'item with id is required' })
    }
    if (!isAuthorizedQuestionId(item.sourceQuestionId)) {
      return res.status(400).json({
        error: 'Refusing to store third-party or unauthorized question content',
      })
    }
    await ensureUser(userId)
    await execute(
      `INSERT INTO review_item_attempts (review_item_id, session_id, user_id, payload)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (review_item_id) DO UPDATE SET payload = EXCLUDED.payload`,
      [item.id, req.params.id, userId, JSON.stringify(item)],
    )
    return res.status(201).json({ ok: true })
  } catch (err) {
    console.error('POST /review/sessions/:id/items error:', err)
    return res.status(500).json({ error: 'Failed to save review item' })
  }
})

router.patch('/items/:id/error', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const category = req.body?.category
    if (typeof category !== 'string' || !category.trim()) {
      return res.status(400).json({ error: 'category is required' })
    }
    await ensureUser(userId)
    const existing = await queryOne<{ entry_id: string }>(
      `SELECT entry_id FROM error_log_entries WHERE entry_id = $1 AND user_id = $2`,
      [req.params.id, userId],
    )
    if (existing) {
      await execute(
        `UPDATE error_log_entries
         SET category = $1, payload = payload || $2::jsonb
         WHERE entry_id = $3 AND user_id = $4`,
        [
          category,
          JSON.stringify({ category, notes: req.body?.notes ?? '' }),
          req.params.id,
          userId,
        ],
      )
    } else {
      await execute(
        `INSERT INTO error_log_entries (entry_id, user_id, category, payload)
         VALUES ($1, $2, $3, $4::jsonb)`,
        [
          req.params.id,
          userId,
          category,
          JSON.stringify(req.body ?? {}),
        ],
      )
    }
    return res.json({ ok: true })
  } catch (err) {
    console.error('PATCH /review/items/:id/error error:', err)
    return res.status(500).json({ error: 'Failed to update error log' })
  }
})

router.get('/analytics', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const attempts = await query<{ overall_correct: number; overall_total: number }>(
      `SELECT overall_correct, overall_total FROM practice_attempts WHERE user_id = $1`,
      [userId],
    )
    const originalCorrect = attempts.reduce((n, r) => n + Number(r.overall_correct), 0)
    const originalTotal = attempts.reduce((n, r) => n + Number(r.overall_total), 0)
    const reviews = await query<{ payload: { isCorrect?: boolean } }>(
      `SELECT payload FROM review_item_attempts WHERE user_id = $1`,
      [userId],
    )
    const reviewTotal = reviews.length
    const reviewCorrect = reviews.filter((r) => r.payload?.isCorrect).length
    return res.json({
      originalCorrect,
      originalTotal,
      reviewCorrect,
      reviewTotal,
    })
  } catch (err) {
    console.error('GET /review/analytics error:', err)
    return res.status(500).json({ error: 'Failed to load review analytics' })
  }
})

function parseTutorBody(body: unknown): ReviewTutorInput | null {
  const rec = asRecord(body)
  if (!rec) return null
  if (!isAuthorizedQuestionId(rec.sourceQuestionId)) return null
  if (typeof rec.prompt !== 'string' || !rec.prompt.trim()) return null
  if (!Array.isArray(rec.choices) || rec.choices.length !== 4) return null
  const messagesRaw = Array.isArray(rec.messages) ? rec.messages : []
  const messages: ChatTurn[] = []
  for (const item of messagesRaw) {
    const turn = asRecord(item)
    if (!turn) return null
    if (turn.role !== 'user' && turn.role !== 'assistant') return null
    if (typeof turn.content !== 'string' || !turn.content.trim()) return null
    messages.push({ role: turn.role, content: turn.content.trim().slice(0, 4000) })
  }
  if (!messages.length) return null
  return {
    sourceQuestionId: rec.sourceQuestionId,
    prompt: rec.prompt.trim().slice(0, 4000),
    passage: typeof rec.passage === 'string' ? rec.passage.slice(0, 4000) : undefined,
    choices: rec.choices.map((c) => String(c).slice(0, 1000)),
    selectedIndex:
      typeof rec.selectedIndex === 'number' ? rec.selectedIndex : null,
    correctIndex: Number(rec.correctIndex ?? 0),
    explanation:
      rec.revealed && typeof rec.explanation === 'string'
        ? rec.explanation.slice(0, 4000)
        : '',
    topic: typeof rec.topic === 'string' ? rec.topic.slice(0, 200) : 'MCAT concept',
    confidence: typeof rec.confidence === 'string' ? rec.confidence : null,
    reasoning: typeof rec.reasoning === 'string' ? rec.reasoning.slice(0, 4000) : '',
    revealed: Boolean(rec.revealed),
    messages,
  }
}

router.post('/tutor', requireAuth, async (req: Request, res: Response) => {
  try {
    const input = parseTutorBody(req.body)
    if (!input) {
      return res.status(400).json({
        error: 'Tutor requests must use authorized ProEdge question ids and a message history',
      })
    }
    const reply = await generateReviewTutorReply(input)
    return res.json({ reply })
  } catch (err) {
    console.error('POST /review/tutor error:', err)
    return res.status(500).json({ error: 'Failed to generate tutor reply' })
  }
})

export default router
