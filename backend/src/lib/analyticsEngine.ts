import { createHash } from 'crypto'
import { execute, query, queryOne } from './db'
import { listPrimaryEvents, loadTokens } from './googleCalendar'

export type TopicRow = {
  topic: string
  sectionKey: string | null
  attempts: number
  correct: number
  accuracy: number | null
  lastPracticed: string | null
  priority: 'high' | 'medium' | 'low'
}

export type MistakeRow = {
  category: string
  topic: string | null
  count: number
}

export type ScorePoint = {
  testDate: string | null
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  source: string | null
  reportId: string | null
  scoreId: string | null
  sourceFileName: string | null
}

const OFFICIAL_SOURCES = new Set(['analytics_pdf', 'pdf_import', 'manual'])

export function isOfficialExamScore(totalScore: number | null, source: string | null): boolean {
  if (totalScore == null || totalScore < 472 || totalScore > 528) return false
  if (source === 'mini_diagnostic' || source === 'diagnostic_test') return false
  return source == null || OFFICIAL_SOURCES.has(source)
}

export function buildOfficialScoreTrend(
  scores: Array<Record<string, unknown>>,
  reports: Array<Record<string, unknown>>,
): ScorePoint[] {
  const trend: ScorePoint[] = []
  const linkedReportIds = new Set<string>()

  for (const row of reports) {
    const point: ScorePoint = {
      testDate: (row.test_date as string) ?? null,
      totalScore: asNumber(row.total_score),
      carsScore: asNumber(row.cars_score),
      bioBiochemScore: asNumber(row.bio_biochem_score),
      chemPhysScore: asNumber(row.chem_phys_score),
      psychSocScore: asNumber(row.psych_soc_score),
      source: 'analytics_pdf',
      reportId: row.report_id ? String(row.report_id) : null,
      scoreId: null,
      sourceFileName: (row.source_file_name as string) ?? null,
    }
    if (!isOfficialExamScore(point.totalScore, point.source)) continue
    if (point.reportId) linkedReportIds.add(point.reportId)
    trend.push(point)
  }

  for (const row of scores) {
    const reportId = row.report_id ? String(row.report_id) : null
    if (reportId && linkedReportIds.has(reportId)) continue
    const point: ScorePoint = {
      testDate: (row.test_date as string) ?? null,
      totalScore: asNumber(row.total_score),
      carsScore: asNumber(row.cars_score),
      bioBiochemScore: asNumber(row.bio_biochem_score),
      chemPhysScore: asNumber(row.chem_phys_score),
      psychSocScore: asNumber(row.psych_soc_score),
      source: (row.source as string) ?? null,
      reportId,
      scoreId: row.score_id ? String(row.score_id) : null,
      sourceFileName: null,
    }
    if (!isOfficialExamScore(point.totalScore, point.source)) continue
    trend.push(point)
  }

  return trend.sort((a, b) => {
    const dateCmp = String(a.testDate ?? '').localeCompare(String(b.testDate ?? ''))
    if (dateCmp !== 0) return dateCmp
    return String(a.reportId ?? a.scoreId ?? '').localeCompare(String(b.reportId ?? b.scoreId ?? ''))
  })
}

export type SectionAnalysis = {
  key: 'chemPhys' | 'cars' | 'bioBiochem' | 'psychSoc'
  label: string
  latestScore: number | null
  practiceAccuracy: number | null
  practiceAttempts: number
}

export type AnalyticsMetrics = {
  currentScore: number | null
  targetScore: number | null
  targetGap: number | null
  examDate: string | null
  hoursPerDay: number | null
  scoreImprovement: number | null
  accuracy: { correct: number; total: number; percent: number | null }
  scoreTrend: ScorePoint[]
  sections: SectionAnalysis[]
  topics: TopicRow[]
  averageResponseTimeMs: number | null
  repeatedMistakes: MistakeRow[]
  studyConsistency: { planned: number; completed: number; percent: number | null }
  confidenceAccuracy: {
    confidentCorrect: number
    confidentTotal: number
    percent: number | null
  }
  reviewRetention: {
    originalMissedReviewed: number
    laterCorrect: number
    percent: number | null
  }
  journal: { entries: number; roughDays: number; skippedSelfReports: number }
  calendar: { connected: boolean; freeHoursNext7: number | null }
  latestReport: {
    reportId: string
    sourceFileName: string | null
    extractionMethod: string | null
    confirmedAt: string | null
    totalScore: number | null
  } | null
  missing: string[]
  fingerprint: string
}

const SECTION_LABELS: Record<SectionAnalysis['key'], string> = {
  chemPhys: 'Chemistry & Physics',
  cars: 'CARS',
  bioBiochem: 'Biology & Biochemistry',
  psychSoc: 'Psychology & Sociology',
}

function asNumber(value: unknown): number | null {
  if (value == null) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asIsoTimestamp(value: unknown): string | null {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }
  const parsed = new Date(String(value))
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function percent(correct: number, total: number): number | null {
  if (total <= 0) return null
  return Math.round((correct / total) * 1000) / 10
}

function topicPriority(accuracy: number | null, attempts: number): TopicRow['priority'] {
  if (attempts <= 0 || accuracy == null) return 'low'
  if (accuracy < 60) return 'high'
  if (accuracy < 80) return 'medium'
  return 'low'
}

export function metricsFingerprint(metrics: Omit<AnalyticsMetrics, 'fingerprint'>): string {
  const payload = {
    currentScore: metrics.currentScore,
    targetScore: metrics.targetScore,
    accuracy: metrics.accuracy,
    scoreImprovement: metrics.scoreImprovement,
    topics: metrics.topics.map((t) => [t.topic, t.attempts, t.correct]),
    sections: metrics.sections.map((s) => [s.key, s.latestScore, s.practiceAttempts, s.practiceAccuracy]),
    mistakes: metrics.repeatedMistakes,
    consistency: metrics.studyConsistency,
    retention: metrics.reviewRetention,
    confidence: metrics.confidenceAccuracy,
    journalEntries: metrics.journal.entries,
    latestReport: metrics.latestReport?.reportId ?? null,
    scoreTrend: metrics.scoreTrend.map((point) => [
      point.reportId,
      point.scoreId,
      point.testDate,
      point.totalScore,
      point.source,
    ]),
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

async function calendarFreeHours(userId: string): Promise<{
  connected: boolean
  freeHoursNext7: number | null
}> {
  const tokens = await loadTokens(userId)
  if (!tokens) return { connected: false, freeHoursNext7: null }
  try {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setDate(start.getDate() + 7)
    const events = await listPrimaryEvents(userId, start.toISOString(), end.toISOString())
    let busyMs = 0
    for (const event of events) {
      if (!event.busy) continue
      const s = new Date(event.start).getTime()
      const e = new Date(event.end).getTime()
      if (Number.isFinite(s) && Number.isFinite(e) && e > s) busyMs += e - s
    }
    const windowMs = 14 * 60 * 60 * 1000 * 7
    const freeMs = Math.max(0, windowMs - busyMs)
    return { connected: true, freeHoursNext7: Math.round((freeMs / 3_600_000) * 10) / 10 }
  } catch {
    return { connected: true, freeHoursNext7: null }
  }
}

export async function persistTopicPerformance(userId: string, topics: TopicRow[]): Promise<void> {
  const names = topics.map((topic) => topic.topic.slice(0, 200))
  if (names.length) {
    await execute(
      `DELETE FROM topic_performance WHERE user_id = $1 AND NOT (topic = ANY($2::text[]))`,
      [userId, names],
    )
  } else {
    await execute(`DELETE FROM topic_performance WHERE user_id = $1`, [userId])
  }
  for (const topic of topics) {
    await execute(
      `INSERT INTO topic_performance (user_id, topic, section_key, attempts, correct, last_practiced)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
       ON CONFLICT (user_id, topic) DO UPDATE SET
         section_key = EXCLUDED.section_key,
         attempts = EXCLUDED.attempts,
         correct = EXCLUDED.correct,
         last_practiced = EXCLUDED.last_practiced`,
      [
        userId,
        topic.topic.slice(0, 200),
        topic.sectionKey,
        topic.attempts,
        topic.correct,
        topic.lastPracticed,
      ],
    )
  }
}

export async function computeAnalyticsMetrics(userId: string): Promise<AnalyticsMetrics> {
  const [profile, scores, reports, items, attempts, reviews, errors, latestRec] =
    await Promise.all([
      queryOne<Record<string, unknown>>(
        `SELECT target_score, TO_CHAR(exam_date, 'YYYY-MM-DD') AS exam_date, hours_per_day, baseline_score, journal_entries, study_day_todos
         FROM profiles WHERE user_id = $1`,
        [userId],
      ),
      query<Record<string, unknown>>(
        `SELECT score_id, report_id, TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date, total_score, cars_score,
                bio_biochem_score, chem_phys_score, psych_soc_score, source
         FROM diagnostic_scores
         WHERE user_id = $1
         ORDER BY test_date ASC NULLS LAST, created_at ASC`,
        [userId],
      ),
      query<Record<string, unknown>>(
        `SELECT report_id, source_file_name, extraction_method, total_score,
                cars_score, bio_biochem_score, chem_phys_score, psych_soc_score,
                TO_CHAR(test_date, 'YYYY-MM-DD') AS test_date, confirmed_at
         FROM analytics_reports
         WHERE user_id = $1 AND confirmation_status = 'confirmed'
         ORDER BY COALESCE(test_date, confirmed_at::date) ASC, confirmed_at ASC`,
        [userId],
      ),
      query<{ payload: unknown }>(
        `SELECT payload FROM practice_attempt_items WHERE user_id = $1`,
        [userId],
      ),
      query<Record<string, unknown>>(
        `SELECT attempt_id, source, completed_at, payload FROM practice_attempts WHERE user_id = $1`,
        [userId],
      ),
      query<{ payload: unknown }>(
        `SELECT payload FROM review_item_attempts WHERE user_id = $1`,
        [userId],
      ),
      query<Record<string, unknown>>(
        `SELECT category, payload FROM error_log_entries WHERE user_id = $1`,
        [userId],
      ),
      queryOne<Record<string, unknown>>(
        `SELECT report_id, source_file_name, extraction_method, total_score, confirmed_at
         FROM analytics_reports
         WHERE user_id = $1 AND confirmation_status = 'confirmed'
         ORDER BY confirmed_at DESC NULLS LAST, created_at DESC
         LIMIT 1`,
        [userId],
      ),
    ])

  void latestRec

  const scoreTrend = buildOfficialScoreTrend(scores, reports)

  const scoredPoints = scoreTrend.filter((p) => p.totalScore != null)
  const currentScore = scoredPoints.length
    ? scoredPoints[scoredPoints.length - 1].totalScore
    : null
  const firstScore = scoredPoints.length ? scoredPoints[0].totalScore : null
  const targetScore = asNumber(profile?.target_score)
  const scoreImprovement =
    firstScore != null && currentScore != null && scoredPoints.length >= 2
      ? currentScore - firstScore
      : null
  const targetGap =
    currentScore != null && targetScore != null ? targetScore - currentScore : null

  let correct = 0
  let total = 0
  const times: number[] = []
  let confidentCorrect = 0
  let confidentTotal = 0
  const topicMap = new Map<string, TopicRow>()
  const sectionPractice: Record<SectionAnalysis['key'], { correct: number; total: number }> = {
    chemPhys: { correct: 0, total: 0 },
    cars: { correct: 0, total: 0 },
    bioBiochem: { correct: 0, total: 0 },
    psychSoc: { correct: 0, total: 0 },
  }
  const originalByQuestion = new Map<string, { isCorrect: boolean }>()

  for (const row of items) {
    const payload = asRecord(row.payload)
    if (!payload) continue
    total += 1
    const isCorrect = payload.isCorrect === true
    if (isCorrect) correct += 1
    const timeMs = asNumber(payload.timeMs)
    if (timeMs != null && timeMs > 0) times.push(timeMs)
    if (payload.confidence === 'confident') {
      confidentTotal += 1
      if (isCorrect) confidentCorrect += 1
    }
    const sectionKey = String(payload.sectionKey ?? '') as SectionAnalysis['key']
    if (sectionPractice[sectionKey]) {
      sectionPractice[sectionKey].total += 1
      if (isCorrect) sectionPractice[sectionKey].correct += 1
    }
    const topic = String(payload.topic ?? '').trim() || 'Unspecified topic'
    const existing = topicMap.get(topic) ?? {
      topic,
      sectionKey: sectionKey || null,
      attempts: 0,
      correct: 0,
      accuracy: null,
      lastPracticed: null,
      priority: 'low' as const,
    }
    existing.attempts += 1
    if (isCorrect) existing.correct += 1
    if (sectionKey) existing.sectionKey = sectionKey
    topicMap.set(topic, existing)
    const qid = String(payload.sourceQuestionId ?? '')
    if (qid) originalByQuestion.set(qid, { isCorrect })
  }

  for (const attempt of attempts) {
    const payload = asRecord(attempt.payload)
    const completedAt = asIsoTimestamp(attempt.completed_at ?? payload?.completedAt)
    const attemptItems = Array.isArray(payload?.items) ? payload.items : []
    for (const raw of attemptItems) {
      const item = asRecord(raw)
      const topic = String(item?.topic ?? '').trim()
      if (!topic) continue
      const row = topicMap.get(topic)
      if (row && completedAt) row.lastPracticed = completedAt
    }
  }

  const topics: TopicRow[] = [...topicMap.values()]
    .map((row) => ({
      ...row,
      accuracy: percent(row.correct, row.attempts),
      priority: topicPriority(percent(row.correct, row.attempts), row.attempts),
    }))
    .sort((a, b) => {
      const order = { high: 0, medium: 1, low: 2 }
      if (order[a.priority] !== order[b.priority]) return order[a.priority] - order[b.priority]
      return (a.accuracy ?? 100) - (b.accuracy ?? 100)
    })

  const mistakeCounts = new Map<string, MistakeRow>()
  for (const row of errors) {
    const payload = asRecord(row.payload)
    const category = String(row.category ?? payload?.category ?? 'unspecified')
    const topic = payload?.topic ? String(payload.topic) : null
    const key = `${category}|${topic ?? ''}`
    const existing = mistakeCounts.get(key) ?? { category, topic, count: 0 }
    existing.count += 1
    mistakeCounts.set(key, existing)
  }
  const repeatedMistakes = [...mistakeCounts.values()]
    .filter((m) => m.count >= 2)
    .sort((a, b) => b.count - a.count)

  let originalMissedReviewed = 0
  let laterCorrect = 0
  const reviewedMissed = new Set<string>()
  for (const row of reviews) {
    const payload = asRecord(row.payload)
    if (!payload) continue
    const qid = String(payload.sourceQuestionId ?? '')
    const original = originalByQuestion.get(qid)
    if (!original || original.isCorrect) continue
    if (payload.isCorrect == null) continue
    if (reviewedMissed.has(qid)) continue
    reviewedMissed.add(qid)
    originalMissedReviewed += 1
    if (payload.isCorrect === true) laterCorrect += 1
    if (payload.confidence === 'confident') {
      confidentTotal += 1
      if (payload.isCorrect === true) confidentCorrect += 1
    }
  }

  const todosRaw = Array.isArray(profile?.study_day_todos) ? profile!.study_day_todos : []
  let planned = 0
  let completedTodos = 0
  for (const raw of todosRaw) {
    const todo = asRecord(raw)
    if (!todo) continue
    planned += 1
    if (todo.completed === true) completedTodos += 1
  }

  const journalRaw = Array.isArray(profile?.journal_entries) ? profile!.journal_entries : []
  let roughDays = 0
  let skippedSelfReports = 0
  for (const raw of journalRaw) {
    const entry = asRecord(raw)
    if (!entry) continue
    if (entry.dayQuality === 'rough' || entry.feltTerrible === true) roughDays += 1
    if (entry.skippedStudySelfReport === true) skippedSelfReports += 1
  }

  const latestScaled = [...scoreTrend]
    .reverse()
    .find(
      (p) =>
        p.totalScore != null &&
        (p.carsScore != null || p.chemPhysScore != null || p.bioBiochemScore != null || p.psychSocScore != null),
    )
  const sections: SectionAnalysis[] = (Object.keys(SECTION_LABELS) as SectionAnalysis['key'][]).map(
    (key) => {
      const latestScore =
        key === 'chemPhys'
          ? latestScaled?.chemPhysScore ?? null
          : key === 'cars'
            ? latestScaled?.carsScore ?? null
            : key === 'bioBiochem'
              ? latestScaled?.bioBiochemScore ?? null
              : latestScaled?.psychSocScore ?? null
      const practice = sectionPractice[key]
      return {
        key,
        label: SECTION_LABELS[key],
        latestScore,
        practiceAccuracy: percent(practice.correct, practice.total),
        practiceAttempts: practice.total,
      }
    },
  )

  const calendar = await calendarFreeHours(userId)
  const missing: string[] = []
  if (currentScore == null) missing.push('No confirmed MCAT or practice-exam score yet.')
  if (targetScore == null) missing.push('Set a target score on your profile.')
  if (total === 0) missing.push('Complete a mini diagnostic, CARS practice, or mini exam to unlock topic accuracy.')
  if (reviews.length === 0) missing.push('Finish a Smart Review session to measure retention.')
  if (planned === 0) missing.push('Add study-day tasks on the calendar to measure consistency.')
  if (journalRaw.length === 0) missing.push('Save a journal entry to include study-habit notes.')
  if (!calendar.connected) missing.push('Connect Google Calendar to include free study windows.')

  const withoutHash: Omit<AnalyticsMetrics, 'fingerprint'> = {
    currentScore,
    targetScore,
    targetGap,
    examDate: profile?.exam_date ? String(profile.exam_date).slice(0, 10) : null,
    hoursPerDay: asNumber(profile?.hours_per_day),
    scoreImprovement,
    accuracy: { correct, total, percent: percent(correct, total) },
    scoreTrend,
    sections,
    topics,
    averageResponseTimeMs: times.length
      ? Math.round(times.reduce((a, b) => a + b, 0) / times.length)
      : null,
    repeatedMistakes,
    studyConsistency: {
      planned,
      completed: completedTodos,
      percent: percent(completedTodos, planned),
    },
    confidenceAccuracy: {
      confidentCorrect,
      confidentTotal,
      percent: percent(confidentCorrect, confidentTotal),
    },
    reviewRetention: {
      originalMissedReviewed,
      laterCorrect,
      percent: percent(laterCorrect, originalMissedReviewed),
    },
    journal: { entries: journalRaw.length, roughDays, skippedSelfReports },
    calendar,
    latestReport: latestRec
      ? {
          reportId: String(latestRec.report_id),
          sourceFileName: (latestRec.source_file_name as string) ?? null,
          extractionMethod: (latestRec.extraction_method as string) ?? null,
          confirmedAt: latestRec.confirmed_at ? String(latestRec.confirmed_at) : null,
          totalScore: asNumber(latestRec.total_score),
        }
      : null,
    missing,
  }

  await persistTopicPerformance(userId, topics)

  return { ...withoutHash, fingerprint: metricsFingerprint(withoutHash) }
}

export function weakestPracticePath(metrics: AnalyticsMetrics): '/practice/cars' | '/diagnostics/test' {
  const ranked = [...metrics.sections].sort((a, b) => {
    const aScore = a.latestScore ?? (a.practiceAccuracy != null ? 118 + a.practiceAccuracy / 10 : 999)
    const bScore = b.latestScore ?? (b.practiceAccuracy != null ? 118 + b.practiceAccuracy / 10 : 999)
    return aScore - bScore
  })
  return ranked[0]?.key === 'cars' ? '/practice/cars' : '/diagnostics/test'
}
