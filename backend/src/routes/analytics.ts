import { Router, Request, Response } from 'express'
import { requireAuth, getUserId } from '../middleware/auth'
import { query, queryOne } from '../lib/db'

const router = Router()

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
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

export default router
