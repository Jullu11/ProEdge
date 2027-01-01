/**
 * ProEdge API client — when enabled, calls proxy through Vite to http://localhost:3001
 *
 * Type conversions handled here:
 * Frontend StudyStatus (kebab) → Backend studyStatus (snake_case)
 * Frontend fullTimeStudying bool → Backend studyLoad string
 */

import type { UserProfile, DiagnosticSummary } from '../types/profile'
import type { PracticeAttempt } from '../types/review'
import { apiAuthHeaders } from './localSession'

/** When false, no `/api` requests are made (avoids Vite proxy ECONNREFUSED if the API is down). */
export function isBackendApiEnabled(): boolean {
  return import.meta.env.VITE_USE_BACKEND_API === 'true'
}

class BackendDisabledError extends Error {
  constructor() {
    super(
      'Backend API disabled (set VITE_USE_BACKEND_API=true when the server is running)',
    )
    this.name = 'BackendDisabledError'
  }
}

// ─── Internal helpers ──────────────────────────────────────────────────────────

async function req<T>(path: string, options?: RequestInit): Promise<T> {
  if (!isBackendApiEnabled()) {
    throw new BackendDisabledError()
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...apiAuthHeaders(options?.headers),
    },
  })

  if (!res.ok) {
    let message = res.statusText
    try {
      const body = await res.json()
      message = body.error ?? message
    } catch {
      /* ignore parse error */
    }
    throw new Error(message)
  }

  return res.json() as Promise<T>
}

// ─── Type adapters ─────────────────────────────────────────────────────────────

/** Convert frontend StudyStatus to the backend snake_case variant. */
function toBackendStudyStatus(s: UserProfile['studyStatus']): string {
  return s.replaceAll('-', '_')
}

/** Convert frontend profile to the shape expected by POST /api/profile */
export function toBackendProfile(p: UserProfile) {
  return {
    name: p.name,
    studyStatus: toBackendStudyStatus(p.studyStatus),
    hoursPerDay: p.hoursPerDay,
    studyLoad: p.fullTimeStudying ? 'full_time_focus' : 'around_school_work',
    targetScore: p.targetScore,
    baselineScore: p.baselineUnknown ? null : p.baselineScore,
    baselineUnknown: p.baselineUnknown,
    examDate: p.examDate,
    studyDays: p.studyDays,
    resources: p.resources,
    resourcesUndecided: p.resourcesUndecided,
    resourceOtherDetail: p.resourceOtherDetail,
    ankiDecks: p.ankiDecks,
    ankiStatus: p.ankiStatus || (p.ankiDecks.length > 0 ? 'selected' : 'undecided'),
    weakSections: p.weakSections,
    weakSectionsUnknown: p.weakSectionsUnknown,
    preferredStudyStartMin: p.preferredStudyStartMin,
    preferredStudyEndMin: p.preferredStudyEndMin,
    studyCalendarEvents: p.studyCalendarEvents,
    onboardingComplete: p.onboardingComplete,
    journalEntries: p.aiJournalEntries,
    studyDayTodos: p.studyDayTodos,
  }
}

// ─── Response types ────────────────────────────────────────────────────────────

export interface BackendProfile {
  profileId: string
  userId: string
  name: string
  studyStatus: string
  hoursPerDay: number
  studyLoad: string
  targetScore: number
  baselineScore: number | null
  baselineUnknown?: boolean
  examDate: string
  resources: string[]
  ankiDecks: string[]
  weakSections: string[]
  studyDays: number[]
  journalEntries?: unknown[]
  studyDayTodos?: unknown[]
  onboardingComplete?: boolean
  ankiStatus?: string
  weakSectionsUnknown?: boolean
  resourcesUndecided?: boolean
  preferredStudyStartMin?: number | null
  preferredStudyEndMin?: number | null
  studyCalendarEvents?: unknown[]
  resourceOtherDetail?: string
  updatedAt: string
}

export interface BackendStudyPlan {
  planId: string
  generatedAt: string
  plan: GeneratedPlan
}

export interface GeneratedPlan {
  overview?: string
  totalWeeks?: number
  phases?: PlanPhase[]
  weeklySchedule?: PlanWeek[]
  milestones?: string[]
  tips?: string[]
  [key: string]: unknown
}

export interface PlanPhase {
  name: string
  weeks: string
  focus: string
  description?: string
}

export interface PlanWeek {
  week: number
  theme?: string
  days?: PlanDay[]
  [key: string]: unknown
}

export interface PlanDay {
  day: string
  tasks: string[]
  [key: string]: unknown
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null
}

function taskToText(task: unknown): string {
  if (typeof task === 'string') return task
  const rec = asRecord(task)
  if (!rec) return String(task ?? '')
  const topic = typeof rec.topic === 'string' ? rec.topic : ''
  const resource = typeof rec.resource === 'string' ? rec.resource : ''
  const mins =
    rec.durationMins != null && Number.isFinite(Number(rec.durationMins))
      ? `${Number(rec.durationMins)} min`
      : ''
  return [topic || resource, mins].filter(Boolean).join(' · ')
}

function normalizePlanDay(raw: unknown, fallbackDay: string): PlanDay {
  const rec = asRecord(raw)
  if (!rec) {
    return { day: fallbackDay, tasks: [String(raw ?? '')].filter(Boolean) }
  }
  const tasks = Array.isArray(rec.tasks)
    ? rec.tasks.map(taskToText).filter(Boolean)
    : []
  return {
    day: String(rec.day ?? fallbackDay),
    tasks,
  }
}

/** Accept both the UI plan shape and the backend Gemini plan shape. */
export function normalizeGeneratedPlan(raw: unknown): GeneratedPlan {
  const o = asRecord(raw) ?? {}
  const phaseSource = Array.isArray(o.phases)
    ? o.phases
    : Array.isArray(o.phaseBreakdown)
      ? o.phaseBreakdown
      : []
  const weekSource = Array.isArray(o.weeklySchedule)
    ? o.weeklySchedule
    : Array.isArray(o.weeks)
      ? o.weeks
      : []
  const tipSource = Array.isArray(o.tips)
    ? o.tips
    : Array.isArray(o.studyTips)
      ? o.studyTips
      : []

  const phases: PlanPhase[] = phaseSource.map((item) => {
    const p = asRecord(item) ?? {}
    return {
      name: String(p.name ?? p.phase ?? 'Phase'),
      weeks: String(p.weeks ?? ''),
      focus: String(p.focus ?? p.goal ?? ''),
      description:
        typeof p.description === 'string' ? p.description : undefined,
    }
  })

  const weeklySchedule: PlanWeek[] = weekSource.map((item, idx) => {
    const w = asRecord(item) ?? {}
    let days: PlanDay[] | undefined
    if (Array.isArray(w.days)) {
      days = w.days.map((day, dayIdx) =>
        normalizePlanDay(day, `Day ${dayIdx + 1}`),
      )
    } else {
      const schedule = asRecord(w.dailySchedule)
      if (schedule) {
        days = Object.entries(schedule).map(([day, tasks]) => ({
          day: day.charAt(0).toUpperCase() + day.slice(1),
          tasks: Array.isArray(tasks)
            ? tasks.map(taskToText).filter(Boolean)
            : [],
        }))
      }
    }
    const weekNum = Number(w.week ?? w.weekNumber ?? idx + 1)
    return {
      week: Number.isFinite(weekNum) ? weekNum : idx + 1,
      theme: typeof w.theme === 'string' ? w.theme : undefined,
      days,
    }
  })

  const tips = tipSource.map(String).filter(Boolean)
  const totalWeeksRaw = Number(o.totalWeeks)
  const totalWeeks = Number.isFinite(totalWeeksRaw)
    ? totalWeeksRaw
    : weeklySchedule.length || undefined
  const overview =
    typeof o.overview === 'string' && o.overview.trim()
      ? o.overview
      : totalWeeks
        ? `${totalWeeks}-week plan with ${phases.length || weeklySchedule.length} scheduled blocks.`
        : undefined

  return {
    ...o,
    overview,
    totalWeeks,
    phases,
    weeklySchedule,
    tips,
  }
}

export interface DiagnosticScoreEntry {
  scoreId: string
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  percentile: number | null
  testDate: string
  source: string
  createdAt: string
}

export interface ScoreTrend {
  testDate: string
  totalScore: number
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  percentile: number | null
  source: string
}

export interface AnalyticsSummary {
  study: {
    totalSessions: number
    totalHours: number
    avgHoursPerSession: number
    totalAnkiCards: number
    lastStudyDate: string | null
    firstStudyDate: string | null
  }
  scores: {
    lowestScore: number | null
    highestScore: number | null
    avgScore: number | null
    totalTests: number
  }
  weeklyActivity: {
    weekStart: string
    hours: number
    sessions: number
    ankiCards: number
  }[]
  moodDistribution: Record<string, number>
}

export interface SectionBreakdown {
  averages: {
    cars: number | null
    bioBiochem: number | null
    chemPhys: number | null
    psychSoc: number | null
  }
  bests: {
    cars: number | null
    bioBiochem: number | null
    chemPhys: number | null
    psychSoc: number | null
  }
}

// ─── Profile endpoints ─────────────────────────────────────────────────────────

/** Save (upsert) the user's profile to the backend database. No-op when API is disabled. */
export async function saveProfile(profile: UserProfile): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req<{ message: string }>('/profile', {
    method: 'POST',
    body: JSON.stringify(toBackendProfile(profile)),
  })
}

export async function completeOnboarding(profile: UserProfile): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req<{ message: string }>('/onboarding/complete', {
    method: 'POST',
    body: JSON.stringify(toBackendProfile(profile)),
  })
}

/** Fetch the stored profile. Returns null if not found (404) or API disabled. */
export async function fetchProfile(): Promise<BackendProfile | null> {
  if (!isBackendApiEnabled()) return null
  try {
    const data = await req<{ profile: BackendProfile }>('/profile')
    return data.profile
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.toLowerCase().includes('not found')
    ) {
      return null
    }
    throw err
  }
}

// ─── Study plan endpoints ──────────────────────────────────────────────────────

/** Trigger Gemini to generate a new study plan and save it to the backend database. */
export async function generatePlan(
  calendarAvailability?: unknown,
): Promise<GeneratedPlan> {
  const data = await req<{ plan: GeneratedPlan }>('/plan/generate', {
    method: 'POST',
    body: JSON.stringify({
      calendarAvailability: calendarAvailability ?? null,
    }),
  })
  return normalizeGeneratedPlan(data.plan)
}

/** Fetch the user's current active study plan. Returns null if none exists. */
export async function fetchActivePlan(): Promise<BackendStudyPlan | null> {
  if (!isBackendApiEnabled()) return null
  try {
    const saved = await req<BackendStudyPlan>('/plan')
    return { ...saved, plan: normalizeGeneratedPlan(saved.plan) }
  } catch (err) {
    if (
      err instanceof Error &&
      /not found|no active study plan/i.test(err.message)
    ) {
      return null
    }
    throw err
  }
}

// ─── Diagnostics endpoints ────────────────────────────────────────────────────

/** Save diagnostic scores from the 10-question mini quiz. */
export async function saveDiagnosticScores(
  summary: DiagnosticSummary,
  baselineScore?: number,
): Promise<DiagnosticScoreEntry | null> {
  if (!isBackendApiEnabled()) return null
  const { sections } = summary
  const totalCorrect = summary.overallCorrect
  const totalPossible = summary.overallTotal

  // Map 0–100 section accuracy to a proportional MCAT sub-score (118–132 per section)
  const sectionToScore = (correct: number, total: number): number | null => {
    if (total === 0) return null
    const accuracy = correct / total
    return Math.round(118 + accuracy * (132 - 118))
  }

  const payload = {
    totalScore: baselineScore ?? null,
    carsScore: sectionToScore(sections.cars.correct, sections.cars.total),
    bioBiochemScore: sectionToScore(
      sections.bioBiochem.correct,
      sections.bioBiochem.total,
    ),
    chemPhysScore: sectionToScore(
      sections.chemPhys.correct,
      sections.chemPhys.total,
    ),
    psychSocScore: sectionToScore(
      sections.psychSoc.correct,
      sections.psychSoc.total,
    ),
    testDate: summary.completedAt.split('T')[0],
    source: 'mini_diagnostic',
    notes: `${totalCorrect}/${totalPossible} correct on 10-question preview`,
  }

  const data = await req<{ scores: DiagnosticScoreEntry }>(
    '/diagnostics/scores',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
  return data.scores
}

/** Upload a PDF score report and have the server parse it. */
export async function uploadDiagnosticPdf(
  file: File,
): Promise<DiagnosticScoreEntry> {
  if (!isBackendApiEnabled()) {
    throw new BackendDisabledError()
  }
  const form = new FormData()
  form.append('file', file)

  const res = await fetch('/api/diagnostics/parse-pdf', {
    method: 'POST',
    headers: apiAuthHeaders(),
    body: form,
  })

  if (!res.ok) {
    let message = res.statusText
    try {
      const body = await res.json()
      message = body.error ?? message
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }

  const data = (await res.json()) as { scores: DiagnosticScoreEntry }
  return data.scores
}

/** Save a manual total score entry. */
export async function saveManualScore(
  totalScore: number,
  testDate?: string,
): Promise<DiagnosticScoreEntry | null> {
  if (!isBackendApiEnabled()) return null
  const data = await req<{ scores: DiagnosticScoreEntry }>(
    '/diagnostics/scores',
    {
      method: 'POST',
      body: JSON.stringify({
        totalScore,
        testDate: testDate ?? new Date().toISOString().split('T')[0],
        source: 'manual',
      }),
    },
  )
  return data.scores
}

/** Fetch diagnostic score history. */
export async function fetchDiagnosticScores(
  limit = 20,
): Promise<DiagnosticScoreEntry[]> {
  if (!isBackendApiEnabled()) return []
  const data = await req<{ scores: DiagnosticScoreEntry[] }>(
    `/diagnostics/scores?limit=${limit}`,
  )
  return data.scores
}

// ─── Analytics endpoints ───────────────────────────────────────────────────────

/** Fetch score trend data for sparklines and trend charts. */
export async function fetchScoreTrend(): Promise<{
  trend: ScoreTrend[]
  improvement: number | null
  dataPoints: number
}> {
  return req('/analytics/scores')
}

/** Fetch aggregate study + score summary. */
export async function fetchAnalyticsSummary(): Promise<AnalyticsSummary> {
  return req('/analytics/summary')
}

/** Fetch per-section average and best scores. */
export async function fetchSectionBreakdown(): Promise<SectionBreakdown> {
  return req('/analytics/section-breakdown')
}

// ─── Progress endpoints ────────────────────────────────────────────────────────

export interface StudyStreak {
  streak: number
  lastStudyDate: string | null
}

export async function fetchStudyStreak(): Promise<StudyStreak> {
  return req('/progress/streak')
}

export async function logStudySession(data: {
  hoursStudied: number
  topicsCovered?: string[]
  ankiCardsReviewed?: number
  notes?: string
  mood?: 'great' | 'good' | 'okay' | 'rough'
}): Promise<void> {
  await req('/progress', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function saveReviewAttemptRemote(
  attempt: PracticeAttempt,
): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req('/review/attempts', {
    method: 'POST',
    body: JSON.stringify({ attempt }),
  })
}

export async function saveReviewSessionRemote(session: {
  id: string
  mode: string
  startedAt: string
}): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req('/review/sessions', {
    method: 'POST',
    body: JSON.stringify({ session }),
  })
}

export async function saveReviewItemRemote(
  sessionId: string,
  item: unknown,
): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req(`/review/sessions/${sessionId}/items`, {
    method: 'POST',
    body: JSON.stringify({ item }),
  })
}

export async function saveReviewErrorRemote(
  entryId: string,
  payload: {
    category: string
    notes?: string
    topic?: string
    sectionKey?: string
  },
): Promise<void> {
  if (!isBackendApiEnabled()) return
  await req(`/review/items/${entryId}/error`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export type ReviewTutorRequest = {
  sourceQuestionId: string
  prompt: string
  passage?: string
  choices: string[]
  selectedIndex: number | null
  correctIndex: number
  explanation: string
  topic: string
  confidence: string | null
  reasoning: string
  revealed: boolean
  messages: { role: 'user' | 'assistant'; content: string }[]
}

export async function requestReviewTutor(
  payload: ReviewTutorRequest,
): Promise<string> {
  if (!isBackendApiEnabled()) {
    throw new BackendDisabledError()
  }
  const data = await req<{ reply: string }>('/review/tutor', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return data.reply
}
