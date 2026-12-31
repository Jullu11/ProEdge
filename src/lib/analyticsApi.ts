import { isBackendApiEnabled } from './api'
import { apiAuthHeaders } from './localSession'
import type { ExtractedScores, ScoreWarning } from './scorePipeline'

async function req<T>(path: string, options?: RequestInit): Promise<T> {
  if (!isBackendApiEnabled()) {
    throw new Error('Backend API disabled. Start the API to use AI Analytics.')
  }
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...apiAuthHeaders(options?.headers),
    },
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(
      typeof body.error === 'string' ? body.error : res.statusText,
    ) as Error & { status?: number; duplicate?: boolean }
    err.status = res.status
    err.duplicate = Boolean(body.duplicate)
    throw err
  }
  return body as T
}

export type AnalyticsPreview = {
  draft: ExtractedScores
  warnings: ScoreWarning[]
  errors: ScoreWarning[]
  duplicate: boolean
  extractionMethod: 'pdfjs' | 'ocr'
  sourceFileName: string | null
  fileHash: string
  excerpt: string
}

export type TopicRow = {
  topic: string
  sectionKey: string | null
  attempts: number
  correct: number
  accuracy: number | null
  lastPracticed: string | null
  priority: 'high' | 'medium' | 'low'
}

export type AnalyticsReport = {
  reportId: string
  sourceFileName: string | null
  extractionMethod: string | null
  testDate: string | null
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  percentile: number | null
  confirmedAt: string | null
  excerpt: string | null
}

export type AnalyticsDashboard = {
  reports?: AnalyticsReport[]
  metrics: {
    currentScore: number | null
    targetScore: number | null
    targetGap: number | null
    examDate: string | null
    hoursPerDay: number | null
    scoreImprovement: number | null
    accuracy: { correct: number; total: number; percent: number | null }
    scoreTrend: Array<{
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
    }>
    sections: Array<{
      key: string
      label: string
      latestScore: number | null
      practiceAccuracy: number | null
      practiceAttempts: number
    }>
    topics: TopicRow[]
    averageResponseTimeMs: number | null
    repeatedMistakes: Array<{
      category: string
      topic: string | null
      count: number
    }>
    studyConsistency: {
      planned: number
      completed: number
      percent: number | null
    }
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
  insights: Array<{ title: string; body: string }> | null
  actions: Array<{
    title: string
    detail: string
    action: 'study_plan' | 'practice' | 'review'
  }> | null
  insightsGeneratedAt: string | null
  insightsStale: boolean
  practicePath: '/practice/cars' | '/diagnostics/test'
}

export async function previewAnalyticsReport(input: {
  cleanedText: string
  sourceFileName: string
  extractionMethod: 'pdfjs' | 'ocr'
  fileHash: string
}): Promise<AnalyticsPreview> {
  return req<AnalyticsPreview>('/analytics/reports/preview', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function confirmAnalyticsReport(input: {
  cleanedText: string
  sourceFileName: string
  extractionMethod: 'pdfjs' | 'ocr'
  fileHash: string
  scores: ExtractedScores
  allowDuplicate?: boolean
}): Promise<unknown> {
  return req('/analytics/reports/confirm', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function fetchAnalyticsDashboard(): Promise<AnalyticsDashboard> {
  return req<AnalyticsDashboard>('/analytics/dashboard')
}

export async function fetchAnalyticsReports(): Promise<AnalyticsReport[]> {
  const data = await req<{ reports: AnalyticsReport[] }>('/analytics/reports')
  return data.reports
}

export async function updateAnalyticsReport(
  reportId: string,
  scores: ExtractedScores,
  allowDuplicate = false,
): Promise<{
  reports: AnalyticsReport[]
  metrics: AnalyticsDashboard['metrics']
  practicePath: AnalyticsDashboard['practicePath']
}> {
  return req(`/analytics/reports/${reportId}`, {
    method: 'PATCH',
    body: JSON.stringify({ scores, allowDuplicate }),
  })
}

export async function deleteAnalyticsReport(reportId: string): Promise<{
  reports: AnalyticsReport[]
  metrics: AnalyticsDashboard['metrics']
  practicePath: AnalyticsDashboard['practicePath']
}> {
  return req(`/analytics/reports/${reportId}`, { method: 'DELETE' })
}

export async function generateAnalyticsInsights(): Promise<{
  metrics: AnalyticsDashboard['metrics']
  insights: {
    insights: AnalyticsDashboard['insights']
    actions: AnalyticsDashboard['actions']
    generatedAt: string | null
    stale: boolean
    error: string | null
  }
  practicePath: AnalyticsDashboard['practicePath']
}> {
  return req('/analytics/insights', { method: 'POST', body: '{}' })
}

export async function refreshAnalyticsCycle(
  generateInsights = false,
): Promise<void> {
  if (!isBackendApiEnabled()) return
  try {
    await req('/analytics/refresh', {
      method: 'POST',
      body: JSON.stringify({ generateInsights }),
    })
  } catch (err) {
    console.warn('[ProEdge] Analytics refresh skipped:', err)
  }
}
