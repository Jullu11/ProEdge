import { createHash } from 'crypto'
import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { execute, query, queryOne } from '../lib/db'
import {
  cleanPdfText,
  extractScoresFromText,
  isDuplicateReport,
  validateScores,
  type DuplicateRow,
  type ExtractedScores,
} from '../lib/scoreValidation'
import {
  computeAnalyticsMetrics,
  weakestPracticePath,
} from '../lib/analyticsEngine'
import { generateAnalyticsInsights } from '../lib/gemini'

const router = Router()

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

async function ensureUser(userId: string): Promise<void> {
  await execute(
    `INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  )
}

async function loadDuplicateRows(userId: string): Promise<DuplicateRow[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT user_id, TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date, total_score,
            source_file_name, file_hash
     FROM analytics_reports
     WHERE user_id = $1 AND confirmation_status = 'confirmed'`,
    [userId],
  )
  return rows.map((row) => ({
    userId: String(row.user_id),
    testDate: (row.test_date as string) ?? null,
    totalScore: asNumber(row.total_score),
    sourceFileName: (row.source_file_name as string) ?? null,
    fileHash: (row.file_hash as string) ?? null,
  }))
}

async function loadLatestInsights(userId: string, fingerprint: string) {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT metrics_hash, insights, actions, created_at
     FROM ai_recommendations
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId],
  )
  if (!row) return { insights: null, actions: null, generatedAt: null, stale: true }
  const stale = String(row.metrics_hash) !== fingerprint
  return {
    insights: row.insights,
    actions: row.actions,
    generatedAt: row.created_at,
    stale,
  }
}

async function generateAndStoreInsights(
  userId: string,
  fingerprint: string,
  metrics: unknown,
  force: boolean,
) {
  const latest = await loadLatestInsights(userId, fingerprint)
  if (!force && latest.insights && !latest.stale) {
    return { ...latest, error: null as string | null }
  }
  try {
    const generated = await generateAnalyticsInsights(metrics)
    await execute(
      `INSERT INTO ai_recommendations (user_id, metrics_hash, insights, actions)
       VALUES ($1, $2, $3::jsonb, $4::jsonb)`,
      [
        userId,
        fingerprint,
        JSON.stringify(generated.insights),
        JSON.stringify(generated.recommendedActions),
      ],
    )
    return {
      insights: generated.insights,
      actions: generated.recommendedActions,
      generatedAt: new Date().toISOString(),
      stale: false,
      error: null as string | null,
    }
  } catch (err) {
    console.error('Gemini insights failed:', err)
    return {
      insights: latest.insights,
      actions: latest.actions,
      generatedAt: latest.generatedAt,
      stale: true,
      error: 'Gemini insights failed.',
    }
  }
}

async function persistConfirmedReport(
  userId: string,
  input: {
    sourceFileName: string | null
    fileHash: string | null
    extractionMethod: string
    cleanedText: string
    scores: ExtractedScores
    warnings: unknown
  },
) {
  await ensureUser(userId)
  const excerpt = input.cleanedText.replace(/\s+/g, ' ').trim().slice(0, 800)
  const inserted = await queryOne<{ report_id: string }>(
    `INSERT INTO analytics_reports
      (user_id, source_file_name, file_hash, extraction_method, raw_excerpt, cleaned_text,
       total_score, cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
       percentile, test_date, confirmation_status, warnings, confirmed_at)
     VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, 'confirmed', $14::jsonb, NOW())
     RETURNING report_id`,
    [
      userId,
      input.sourceFileName,
      input.fileHash,
      input.extractionMethod,
      excerpt,
      input.cleanedText.slice(0, 20000),
      input.scores.totalScore,
      input.scores.carsScore,
      input.scores.bioBiochemScore,
      input.scores.chemPhysScore,
      input.scores.psychSocScore,
      input.scores.percentile,
      input.scores.testDate,
      JSON.stringify(input.warnings ?? []),
    ],
  )

  await execute(
    `INSERT INTO diagnostic_scores
      (user_id, total_score, cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
       percentile, test_date, source, raw_pdf_text)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, 'analytics_pdf', $9)`,
    [
      userId,
      input.scores.totalScore,
      input.scores.carsScore,
      input.scores.bioBiochemScore,
      input.scores.chemPhysScore,
      input.scores.psychSocScore,
      input.scores.percentile,
      input.scores.testDate,
      excerpt,
    ],
  )

  return inserted?.report_id ?? null
}

// GET /api/analytics/scores — score trend over time
router.get('/scores', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const rows = await query<Record<string, unknown>>(
      `SELECT
        TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date,
        total_score,
        cars_score,
        bio_biochem_score,
        chem_phys_score,
        psych_soc_score,
        percentile,
        source
      FROM diagnostic_scores
      WHERE user_id = $1
        AND total_score IS NOT NULL
      ORDER BY test_date ASC`,
      [userId]
    )

    const trend = rows.map((r) => ({
      testDate: r.test_date,
      totalScore: asNumber(r.total_score),
      carsScore: asNumber(r.cars_score),
      bioBiochemScore: asNumber(r.bio_biochem_score),
      chemPhysScore: asNumber(r.chem_phys_score),
      psychSocScore: asNumber(r.psych_soc_score),
      percentile: asNumber(r.percentile),
      source: r.source,
    }))

    const improvement =
      trend.length >= 2 && trend[trend.length - 1].totalScore != null && trend[0].totalScore != null
        ? (trend[trend.length - 1].totalScore as number) - (trend[0].totalScore as number)
        : null

    return res.json({ trend, improvement, dataPoints: trend.length })
  } catch (err) {
    console.error('GET /analytics/scores error:', err)
    return res.status(500).json({ error: 'Failed to fetch score trends' })
  }
})

// GET /api/analytics/summary — overall study summary
router.get('/summary', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const [studySummary, scoreSummary, recentActivity] = await Promise.all([
      queryOne<Record<string, unknown>>(
        `SELECT
          COUNT(*)                   AS total_sessions,
          SUM(hours_studied)         AS total_hours,
          AVG(hours_studied)         AS avg_hours_per_session,
          SUM(anki_cards_reviewed)   AS total_anki_cards,
          MAX(TO_CHAR(log_date, 'YYYY-MM-DD')) AS last_study_date,
          MIN(TO_CHAR(log_date, 'YYYY-MM-DD')) AS first_study_date
        FROM progress_logs
        WHERE user_id = $1`,
        [userId]
      ),

      queryOne<Record<string, unknown>>(
        `SELECT
          MIN(total_score)  AS lowest_score,
          MAX(total_score)  AS highest_score,
          AVG(total_score)  AS avg_score,
          COUNT(*)          AS total_tests
        FROM diagnostic_scores
        WHERE user_id = $1 AND total_score IS NOT NULL`,
        [userId]
      ),

      query<Record<string, unknown>>(
        `SELECT
          TO_CHAR(DATE_TRUNC('week', log_date), 'YYYY-MM-DD') AS week_start,
          SUM(hours_studied)                                  AS hours,
          COUNT(*)                                            AS sessions,
          SUM(anki_cards_reviewed)                            AS anki_cards
        FROM progress_logs
        WHERE user_id = $1
          AND log_date >= CURRENT_DATE - INTERVAL '8 weeks'
        GROUP BY DATE_TRUNC('week', log_date)
        ORDER BY week_start ASC`,
        [userId]
      ),
    ])

    const moodRows = await query<Record<string, unknown>>(
      `SELECT mood, COUNT(*) AS count
       FROM progress_logs
       WHERE user_id = $1
       GROUP BY mood`,
      [userId]
    )

    const moodDistribution = Object.fromEntries(
      moodRows.map((r) => [r.mood as string, Number(r.count)])
    )

    return res.json({
      study: {
        totalSessions: Number(studySummary?.total_sessions ?? 0),
        totalHours: asNumber(studySummary?.total_hours) ?? 0,
        avgHoursPerSession: asNumber(studySummary?.avg_hours_per_session) ?? 0,
        totalAnkiCards: asNumber(studySummary?.total_anki_cards) ?? 0,
        lastStudyDate: studySummary?.last_study_date ?? null,
        firstStudyDate: studySummary?.first_study_date ?? null,
      },
      scores: {
        lowestScore: asNumber(scoreSummary?.lowest_score),
        highestScore: asNumber(scoreSummary?.highest_score),
        avgScore: asNumber(scoreSummary?.avg_score),
        totalTests: Number(scoreSummary?.total_tests ?? 0),
      },
      weeklyActivity: recentActivity.map((r) => ({
        weekStart: r.week_start,
        hours: asNumber(r.hours) ?? 0,
        sessions: Number(r.sessions ?? 0),
        ankiCards: asNumber(r.anki_cards) ?? 0,
      })),
      moodDistribution,
    })
  } catch (err) {
    console.error('GET /analytics/summary error:', err)
    return res.status(500).json({ error: 'Failed to fetch analytics summary' })
  }
})

// GET /api/analytics/section-breakdown — per-section score analysis
router.get('/section-breakdown', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)

    const rows = await query<Record<string, unknown>>(
      `SELECT
        AVG(cars_score)        AS avg_cars,
        AVG(bio_biochem_score) AS avg_bio_biochem,
        AVG(chem_phys_score)   AS avg_chem_phys,
        AVG(psych_soc_score)   AS avg_psych_soc,
        MAX(cars_score)        AS best_cars,
        MAX(bio_biochem_score) AS best_bio_biochem,
        MAX(chem_phys_score)   AS best_chem_phys,
        MAX(psych_soc_score)   AS best_psych_soc
      FROM diagnostic_scores
      WHERE user_id = $1`,
      [userId]
    )

    const r = rows[0] ?? {}
    return res.json({
      averages: {
        cars: asNumber(r.avg_cars),
        bioBiochem: asNumber(r.avg_bio_biochem),
        chemPhys: asNumber(r.avg_chem_phys),
        psychSoc: asNumber(r.avg_psych_soc),
      },
      bests: {
        cars: asNumber(r.best_cars),
        bioBiochem: asNumber(r.best_bio_biochem),
        chemPhys: asNumber(r.best_chem_phys),
        psychSoc: asNumber(r.best_psych_soc),
      },
    })
  } catch (err) {
    console.error('GET /analytics/section-breakdown error:', err)
    return res.status(500).json({ error: 'Failed to fetch section breakdown' })
  }
})

router.post('/reports/preview', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const cleanedText = cleanPdfText(String(req.body?.cleanedText ?? ''))
    if (!cleanedText) {
      return res.status(400).json({ error: 'cleanedText is required' })
    }
    const sourceFileName =
      typeof req.body?.sourceFileName === 'string' ? req.body.sourceFileName.slice(0, 255) : null
    const extractionMethod =
      req.body?.extractionMethod === 'ocr' ? 'ocr' : 'pdfjs'
    const fileHash =
      typeof req.body?.fileHash === 'string' && req.body.fileHash.trim()
        ? req.body.fileHash.trim().slice(0, 128)
        : hashText(cleanedText)

    const extracted = extractScoresFromText(cleanedText)
    const provided = req.body?.scores && typeof req.body.scores === 'object' ? req.body.scores : {}
    const merged = {
      ...extracted,
      ...Object.fromEntries(
        Object.entries(provided).filter(([, value]) => value !== undefined),
      ),
    }
    const validation = validateScores(merged)
    const duplicate = isDuplicateReport(
      {
        userId,
        testDate: validation.scores.testDate,
        totalScore: validation.scores.totalScore,
        sourceFileName,
        fileHash,
      },
      await loadDuplicateRows(userId),
    )

    const warnings = [...validation.warnings]
    if (duplicate) {
      warnings.push({
        code: 'duplicate',
        message: 'This report looks like a duplicate of a previously confirmed score report.',
      })
    }

    return res.json({
      draft: validation.scores,
      warnings,
      errors: validation.errors,
      duplicate,
      extractionMethod,
      sourceFileName,
      fileHash,
      excerpt: cleanedText.replace(/\s+/g, ' ').trim().slice(0, 800),
    })
  } catch (err) {
    console.error('POST /analytics/reports/preview error:', err)
    return res.status(500).json({ error: 'Failed to preview report' })
  }
})

router.post('/reports/confirm', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const cleanedText = cleanPdfText(String(req.body?.cleanedText ?? ''))
    if (!cleanedText) {
      return res.status(400).json({ error: 'cleanedText is required' })
    }
    const validation = validateScores(req.body?.scores ?? req.body ?? {})
    if (validation.errors.length) {
      return res.status(400).json({
        error: validation.errors[0].message,
        errors: validation.errors,
      })
    }

    const sourceFileName =
      typeof req.body?.sourceFileName === 'string' ? req.body.sourceFileName.slice(0, 255) : null
    const extractionMethod = req.body?.extractionMethod === 'ocr' ? 'ocr' : 'pdfjs'
    const fileHash =
      typeof req.body?.fileHash === 'string' && req.body.fileHash.trim()
        ? req.body.fileHash.trim().slice(0, 128)
        : hashText(cleanedText)

    const duplicate = isDuplicateReport(
      {
        userId,
        testDate: validation.scores.testDate,
        totalScore: validation.scores.totalScore,
        sourceFileName,
        fileHash,
      },
      await loadDuplicateRows(userId),
    )
    if (duplicate && req.body?.allowDuplicate !== true) {
      return res.status(409).json({
        error: 'This report looks like a duplicate. Confirm again if you still want to save it.',
        duplicate: true,
      })
    }

    const reportId = await persistConfirmedReport(userId, {
      sourceFileName,
      fileHash,
      extractionMethod,
      cleanedText,
      scores: validation.scores,
      warnings: validation.warnings,
    })

    const metrics = await computeAnalyticsMetrics(userId)
    const insights = await generateAndStoreInsights(userId, metrics.fingerprint, metrics, true)

    return res.status(201).json({
      reportId,
      scores: validation.scores,
      metrics,
      insights,
      practicePath: weakestPracticePath(metrics),
    })
  } catch (err) {
    console.error('POST /analytics/reports/confirm error:', err)
    return res.status(500).json({ error: 'Failed to save confirmed report' })
  }
})

router.get('/dashboard', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const metrics = await computeAnalyticsMetrics(userId)
    const stored = await loadLatestInsights(userId, metrics.fingerprint)
    return res.json({
      metrics,
      insights: stored.insights,
      actions: stored.actions,
      insightsGeneratedAt: stored.generatedAt,
      insightsStale: stored.stale,
      practicePath: weakestPracticePath(metrics),
    })
  } catch (err) {
    console.error('GET /analytics/dashboard error:', err)
    return res.status(500).json({ error: 'Failed to load analytics dashboard' })
  }
})

router.post('/insights', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const metrics = await computeAnalyticsMetrics(userId)
    const insights = await generateAndStoreInsights(
      userId,
      metrics.fingerprint,
      metrics,
      true,
    )
    return res.json({ metrics, insights, practicePath: weakestPracticePath(metrics) })
  } catch (err) {
    console.error('POST /analytics/insights error:', err)
    return res.status(500).json({ error: 'Failed to generate insights' })
  }
})

router.post('/refresh', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const metrics = await computeAnalyticsMetrics(userId)
    const force = req.body?.generateInsights === true
    const stored = await loadLatestInsights(userId, metrics.fingerprint)
    const shouldGenerate = force || stored.stale || !stored.insights
    const insights = shouldGenerate
      ? await generateAndStoreInsights(userId, metrics.fingerprint, metrics, force)
      : { ...stored, error: null as string | null }
    return res.json({ metrics, insights, refreshed: true })
  } catch (err) {
    console.error('POST /analytics/refresh error:', err)
    return res.status(500).json({ error: 'Failed to refresh analytics' })
  }
})

export default router
