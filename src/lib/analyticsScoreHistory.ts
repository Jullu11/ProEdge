export type ScoreSourceFilter =
  | 'all'
  | 'analytics_pdf'
  | 'manual'
  | 'pdf_import'

export type ScoreTrendPoint = {
  testDate: string | null
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  source: string | null
  reportId?: string | null
  scoreId?: string | null
  sourceFileName?: string | null
}

export function isOfficialExamScore(
  totalScore: number | null,
  source: string | null,
) {
  if (totalScore == null || totalScore < 472 || totalScore > 528) return false
  if (source === 'mini_diagnostic' || source === 'diagnostic_test') return false
  return (
    source == null ||
    source === 'analytics_pdf' ||
    source === 'manual' ||
    source === 'pdf_import'
  )
}

export function examDisplayName(point: ScoreTrendPoint) {
  if (point.sourceFileName?.trim()) return point.sourceFileName
  if (point.source === 'manual') return 'Manual score'
  if (point.source === 'pdf_import') return 'Diagnostic PDF'
  if (point.source === 'analytics_pdf') return 'Uploaded report'
  return 'Exam score'
}

export function filterScoreTrend(
  points: ScoreTrendPoint[],
  filter: ScoreSourceFilter,
  fromDate?: string | null,
  toDate?: string | null,
) {
  return points.filter((point) => {
    if (!isOfficialExamScore(point.totalScore, point.source)) return false
    if (filter !== 'all' && point.source !== filter) return false
    if (fromDate && point.testDate && point.testDate < fromDate) return false
    if (toDate && point.testDate && point.testDate > toDate) return false
    if ((fromDate || toDate) && !point.testDate) return false
    return true
  })
}

export function targetStatus(
  currentScore: number | null,
  targetScore: number | null,
) {
  if (currentScore == null || targetScore == null) {
    return {
      label: 'Remaining gap',
      value: null as number | null,
      hint: 'Points to target',
    }
  }
  if (currentScore === targetScore) {
    return { label: 'Target achieved', value: 0, hint: 'On target' }
  }
  if (currentScore > targetScore) {
    return {
      label: 'Above target',
      value: currentScore - targetScore,
      hint: 'Points above target',
    }
  }
  return {
    label: 'Remaining gap',
    value: targetScore - currentScore,
    hint: 'Points to target',
  }
}

export function shouldLinkHistoricalPair(
  reportCount: number,
  scoreCount: number,
) {
  return reportCount === 1 && scoreCount === 1
}
