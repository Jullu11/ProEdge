import { createHash } from 'crypto'
import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { execute, query, queryOne, withTransaction, type DbClient } from '../lib/db'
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

class DuplicateReportError extends Error {
  duplicate = true
  constructor() {
    super('This report looks like a duplicate. Confirm again if you still want to save it.')
  }
}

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

async function loadDuplicateRows(
  userId: string,
  exceptReportId?: string,
  db: Pick<DbClient, 'query'> = { query },
): Promise<DuplicateRow[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT user_id, TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date, total_score,
            source_file_name, file_hash
     FROM analytics_reports
     WHERE user_id = $1 AND confirmation_status = 'confirmed'
       AND ($2::uuid IS NULL OR report_id <> $2::uuid)`,
    [userId, exceptReportId ?? null],
  )
  return rows.map((row) => ({
    userId: String(row.user_id),
    testDate: (row.test_date as string) ?? null,
    totalScore: asNumber(row.total_score),
    sourceFileName: (row.source_file_name as string) ?? null,
    fileHash: (row.file_hash as string) ?? null,
  }))
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  )
}

function mapReport(row: Record<string, unknown>) {
  return {
    reportId: String(row.report_id),
    sourceFileName: (row.source_file_name as string) ?? null,
    extractionMethod: (row.extraction_method as string) ?? null,
    testDate: (row.test_date as string) ?? null,
    totalScore: asNumber(row.total_score),
    carsScore: asNumber(row.cars_score),
    bioBiochemScore: asNumber(row.bio_biochem_score),
    chemPhysScore: asNumber(row.chem_phys_score),
    psychSocScore: asNumber(row.psych_soc_score),
    percentile: asNumber(row.percentile),
    confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
    excerpt: (row.raw_excerpt as string) ?? null,
  }
}

async function loadConfirmedReports(userId: string) {
  const rows = await query<Record<string, unknown>>(
    `SELECT report_id, source_file_name, extraction_method,
            TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date,
            total_score, cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
            percentile, confirmed_at, raw_excerpt
     FROM analytics_reports
     WHERE user_id = $1 AND confirmation_status = 'confirmed'
     ORDER BY COALESCE(test_date, confirmed_at::date) DESC, confirmed_at DESC`,
    [userId],
  )
  return rows.map(mapReport)
}

async function loadOwnedReport(userId: string, reportId: string) {
  return queryOne<Record<string, unknown>>(
    `SELECT report_id, source_file_name, extraction_method, file_hash,
            TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date,
            total_score, cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
            percentile, confirmed_at, raw_excerpt
     FROM analytics_reports
     WHERE user_id = $1 AND report_id = $2 AND confirmation_status = 'confirmed'`,
    [userId, reportId],
  )
}

async function lockUserReports(tx: DbClient, userId: string): Promise<void> {
  await tx.execute(`SELECT pg_advisory_xact_lock(hashtext($1))`, [userId])
}

async function upsertLinkedDiagnosticScore(
  tx: DbClient,
  userId: string,
  reportId: string,
  scores: ExtractedScores,
  excerpt: string | null,
) {
  const existing = await tx.queryOne<{ score_id: string }>(
    `SELECT score_id FROM diagnostic_scores WHERE user_id = $1 AND report_id = $2`,
    [userId, reportId],
  )
  if (existing) {
    await tx.execute(
      `UPDATE diagnostic_scores
       SET total_score = $1, cars_score = $2, bio_biochem_score = $3, chem_phys_score = $4,
           psych_soc_score = $5, percentile = $6, test_date = $7::date
       WHERE score_id = $8 AND user_id = $9 AND report_id = $10`,
      [
        scores.totalScore,
        scores.carsScore,
        scores.bioBiochemScore,
        scores.chemPhysScore,
        scores.psychSocScore,
        scores.percentile,
        scores.testDate,
        existing.score_id,
        userId,
        reportId,
      ],
    )
    return
  }
  await tx.execute(
    `INSERT INTO diagnostic_scores
      (user_id, total_score, cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
       percentile, test_date, source, raw_pdf_text, report_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, 'analytics_pdf', $9, $10)`,
    [
      userId,
      scores.totalScore,
      scores.carsScore,
      scores.bioBiochemScore,
      scores.chemPhysScore,
      scores.psychSocScore,
      scores.percentile,
      scores.testDate,
      excerpt,
      reportId,
    ],
  )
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
  tx: DbClient,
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
  await tx.execute(
    `INSERT INTO users (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  )
  const excerpt = input.cleanedText.replace(/\s+/g, ' ').trim().slice(0, 800)
  const inserted = await tx.queryOne<{ report_id: string }>(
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
  const reportId = inserted?.report_id ?? null
  if (!reportId) {
    throw new Error('Failed to save confirmed report')
  }
  await upsertLinkedDiagnosticScore(tx, userId, reportId, input.scores, excerpt)
  return reportId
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

    const reportId = await withTransaction(async (tx) => {
      await lockUserReports(tx, userId)
      const duplicate = isDuplicateReport(
        {
          userId,
          testDate: validation.scores.testDate,
          totalScore: validation.scores.totalScore,
          sourceFileName,
          fileHash,
        },
        await loadDuplicateRows(userId, undefined, tx),
      )
      if (duplicate && req.body?.allowDuplicate !== true) {
        throw new DuplicateReportError()
      }
      return persistConfirmedReport(tx, userId, {
        sourceFileName,
        fileHash,
        extractionMethod,
        cleanedText,
        scores: validation.scores,
        warnings: validation.warnings,
      })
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
    if (err instanceof DuplicateReportError) {
      return res.status(409).json({ error: err.message, duplicate: true })
    }
    console.error('POST /analytics/reports/confirm error:', err)
    return res.status(500).json({ error: 'Failed to save confirmed report' })
  }
})

router.get('/reports', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    return res.json({ reports: await loadConfirmedReports(userId) })
  } catch (err) {
    console.error('GET /analytics/reports error:', err)
    return res.status(500).json({ error: 'Failed to load reports' })
  }
})

router.patch('/reports/:reportId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const reportId = String(req.params.reportId ?? '')
    if (!isUuid(reportId)) {
      return res.status(400).json({ error: 'Invalid report id' })
    }
    const existing = await loadOwnedReport(userId, reportId)
    if (!existing) {
      return res.status(404).json({ error: 'Report not found' })
    }
    const validation = validateScores(req.body?.scores ?? req.body ?? {})
    if (validation.errors.length) {
      return res.status(400).json({
        error: validation.errors[0].message,
        errors: validation.errors,
      })
    }
    await withTransaction(async (tx) => {
      await lockUserReports(tx, userId)
      const duplicate = isDuplicateReport(
        {
          userId,
          testDate: validation.scores.testDate,
          totalScore: validation.scores.totalScore,
          sourceFileName: (existing.source_file_name as string) ?? null,
          fileHash: (existing.file_hash as string) ?? null,
        },
        await loadDuplicateRows(userId, reportId, tx),
      )
      if (duplicate && req.body?.allowDuplicate !== true) {
        throw new DuplicateReportError()
      }
      await tx.execute(
        `UPDATE analytics_reports
         SET total_score = $1, cars_score = $2, bio_biochem_score = $3, chem_phys_score = $4,
             psych_soc_score = $5, percentile = $6, test_date = $7::date, warnings = $8::jsonb
         WHERE report_id = $9 AND user_id = $10`,
        [
          validation.scores.totalScore,
          validation.scores.carsScore,
          validation.scores.bioBiochemScore,
          validation.scores.chemPhysScore,
          validation.scores.psychSocScore,
          validation.scores.percentile,
          validation.scores.testDate,
          JSON.stringify(validation.warnings ?? []),
          reportId,
          userId,
        ],
      )
      await upsertLinkedDiagnosticScore(
        tx,
        userId,
        reportId,
        validation.scores,
        (existing.raw_excerpt as string) ?? null,
      )
    })

    const metrics = await computeAnalyticsMetrics(userId)
    const updated = await loadOwnedReport(userId, reportId)
    return res.json({
      report: updated ? mapReport(updated) : null,
      metrics,
      reports: await loadConfirmedReports(userId),
      practicePath: weakestPracticePath(metrics),
    })
  } catch (err) {
    if (err instanceof DuplicateReportError) {
      return res.status(409).json({ error: err.message, duplicate: true })
    }
    console.error('PATCH /analytics/reports/:id error:', err)
    return res.status(500).json({ error: 'Failed to update report' })
  }
})

router.delete('/reports/:reportId', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const reportId = String(req.params.reportId ?? '')
    if (!isUuid(reportId)) {
      return res.status(400).json({ error: 'Invalid report id' })
    }
    const existing = await loadOwnedReport(userId, reportId)
    if (!existing) {
      return res.status(404).json({ error: 'Report not found' })
    }
    await withTransaction(async (tx) => {
      await lockUserReports(tx, userId)
      await tx.execute(
        `DELETE FROM diagnostic_scores WHERE report_id = $1 AND user_id = $2`,
        [reportId, userId],
      )
      await tx.execute(
        `DELETE FROM analytics_reports WHERE report_id = $1 AND user_id = $2`,
        [reportId, userId],
      )
    })
    const metrics = await computeAnalyticsMetrics(userId)
    return res.json({
      metrics,
      reports: await loadConfirmedReports(userId),
      practicePath: weakestPracticePath(metrics),
    })
  } catch (err) {
    console.error('DELETE /analytics/reports/:id error:', err)
    return res.status(500).json({ error: 'Failed to delete report' })
  }
})

router.get('/dashboard', requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req)
    const metrics = await computeAnalyticsMetrics(userId)
    const stored = await loadLatestInsights(userId, metrics.fingerprint)
    return res.json({
      metrics,
      reports: await loadConfirmedReports(userId),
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
