import { Router, Request, Response } from 'express'
import multer from 'multer'
import { requireAuth, getUserId } from '../middleware/auth'
import { query, execute } from '../lib/db'
import { parseDiagnosticPdf } from '../lib/pdf'
import { DiagnosticScores } from '../types'
import { validateScores } from '../lib/scoreValidation'

const router = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true)
    } else {
      cb(new Error('Only PDF files are allowed'))
    }
  },
})

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// POST /api/diagnostics/parse-pdf
router.post(
  '/parse-pdf',
  requireAuth,
  upload.single('file'),
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No PDF file uploaded' })
      }

      const userId = getUserId(req)
      const scores = await parseDiagnosticPdf(req.file.buffer)
      const validation = validateScores(scores)
      if (validation.errors.length) {
        return res.status(400).json({
          error: validation.errors[0].message,
          errors: validation.errors,
          scores: validation.scores,
        })
      }

      await saveScores(userId, { ...scores, ...validation.scores })

      return res.status(201).json({ scores })
    } catch (err) {
      console.error('POST /diagnostics/parse-pdf error:', err)
      return res.status(500).json({ error: 'Failed to parse PDF' })
    }
  }
)

// POST /api/diagnostics/scores — manual entry
router.post('/scores', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const body = req.body as Partial<DiagnosticScores>

    const validation = validateScores({
      totalScore: body.totalScore ?? null,
      carsScore: body.carsScore ?? null,
      bioBiochemScore: body.bioBiochemScore ?? null,
      chemPhysScore: body.chemPhysScore ?? null,
      psychSocScore: body.psychSocScore ?? null,
      percentile: body.percentile ?? null,
      testDate: body.testDate ?? new Date().toISOString().split('T')[0],
    })
    const rangeErrors = validation.errors.filter((e) => e.code !== 'section_sum')
    if (rangeErrors.length) {
      return res.status(400).json({
        error: rangeErrors[0].message,
        errors: rangeErrors,
      })
    }

    const scores: DiagnosticScores = {
      totalScore: validation.scores.totalScore,
      carsScore: validation.scores.carsScore,
      bioBiochemScore: validation.scores.bioBiochemScore,
      chemPhysScore: validation.scores.chemPhysScore,
      psychSocScore: validation.scores.psychSocScore,
      percentile: validation.scores.percentile,
      testDate: validation.scores.testDate,
      source: 'manual',
    }

    await saveScores(userId, scores)

    return res.status(201).json({ scores })
  } catch (err) {
    console.error('POST /diagnostics/scores error:', err)
    return res.status(500).json({ error: 'Failed to save scores' })
  }
})

// GET /api/diagnostics/scores
router.get('/scores', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const limit = Math.min(parseInt(req.query.limit as string) || 20, 50)

    const rows = await query<Record<string, unknown>>(
      `SELECT
        score_id,
        total_score,
        cars_score,
        bio_biochem_score,
        chem_phys_score,
        psych_soc_score,
        percentile,
        TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date,
        source,
        created_at
      FROM diagnostic_scores
      WHERE user_id = $1
      ORDER BY test_date DESC, created_at DESC
      LIMIT $2`,
      [userId, limit]
    )

    return res.json({
      scores: rows.map((r) => ({
        scoreId: r.score_id,
        totalScore: asNumber(r.total_score),
        carsScore: asNumber(r.cars_score),
        bioBiochemScore: asNumber(r.bio_biochem_score),
        chemPhysScore: asNumber(r.chem_phys_score),
        psychSocScore: asNumber(r.psych_soc_score),
        percentile: asNumber(r.percentile),
        testDate: r.test_date,
        source: r.source,
        createdAt: r.created_at,
      })),
    })
  } catch (err) {
    console.error('GET /diagnostics/scores error:', err)
    return res.status(500).json({ error: 'Failed to fetch scores' })
  }
})

async function saveScores(userId: string, scores: DiagnosticScores): Promise<void> {
  await execute(
    `INSERT INTO users (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  )

  await execute(
    `INSERT INTO diagnostic_scores
      (user_id, total_score, cars_score, bio_biochem_score,
       chem_phys_score, psych_soc_score, percentile,
       test_date, source, raw_pdf_text)
    VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10)`,
    [
      userId,
      scores.totalScore,
      scores.carsScore,
      scores.bioBiochemScore,
      scores.chemPhysScore,
      scores.psychSocScore,
      scores.percentile,
      scores.testDate,
      scores.source,
      scores.rawPdfText ?? null,
    ]
  )
}

export default router
