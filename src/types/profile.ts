import type { AiAnalyticsSnapshot } from './analytics'
import type { ImportedDiagnosticReport } from './diagnosticImport'
import type { AiJournalEntry } from './journal'

export type StudyStatus =
  | 'full-time-student'
  | 'part-time-student'
  | 'gap-year'
  | 'working-full-time'

export const STUDY_STATUS_LABELS: Record<StudyStatus, string> = {
  'full-time-student': 'Full-time student',
  'part-time-student': 'Part-time student',
  'gap-year': 'Gap year',
  'working-full-time': 'Working full-time',
}

export type StudyCalendarEvent = {
  id: string
  /** Local calendar date yyyy-mm-dd */
  date: string
  title: string
}

/**
 * Where a calendar task came from — drives colors/labels in the UI.
 * Questionnaire weak sections → `weak_section`; prep books → `resource`; etc.
 */
export type CalendarRecommendationKind =
  | 'weak_section'
  | 'cars'
  | 'science'
  | 'anki'
  | 'resource'
  | 'mixed'
  | 'recap'
  | 'general'

/** Auto-filled rows from suggestion templates (not manual or Gemini merge). */
export type StudyDayTodoFillSource = 'diagnostic' | 'questionnaire'

/** Checkable daily tasks on the study calendar (max ~6 per day in UI). */
export type StudyDayTodo = {
  id: string
  /** Local calendar date yyyy-mm-dd */
  date: string
  title: string
  completed: boolean
  /** From questionnaire/Gemini heuristics; omit on older saved data */
  kind?: CalendarRecommendationKind
  /** Present when this row came from calendar suggestion auto-fill */
  fillSource?: StudyDayTodoFillSource
}

export type DiagnosticSectionKey =
  | 'chemPhys'
  | 'cars'
  | 'bioBiochem'
  | 'psychSoc'

export const DIAGNOSTIC_SECTION_LABELS: Record<DiagnosticSectionKey, string> = {
  chemPhys: 'Chemistry & Physics',
  cars: 'Critical Analysis & Reasoning (CARS)',
  bioBiochem: 'Biology & Biochemistry',
  psychSoc: 'Psychology & Sociology',
}

export const DIAGNOSTIC_SECTION_SHORT: Record<DiagnosticSectionKey, string> = {
  chemPhys: 'Chem / Phys',
  cars: 'CARS',
  bioBiochem: 'Bio / Biochem',
  psychSoc: 'Psych / Soc',
}

/** Optional hints when a section scores low (UI copy only). */
export const DIAGNOSTIC_WEAK_HINTS: Record<DiagnosticSectionKey, string> = {
  chemPhys: 'Thermodynamics, kinetics, electrochemistry',
  cars: 'Author reasoning, inference from the passage',
  bioBiochem: 'Metabolism, genetics, lab techniques',
  psychSoc: 'Research methods, theories, data interpretation',
}

/** One row from the last completed mini diagnostic (order matches the quiz). */
export type DiagnosticQuestionResult = {
  /** 1-based position in the quiz */
  index: number
  sectionShort: string
  sectionTitle: string
  prompt: string
  choices: [string, string, string, string]
  selectedIndex: number
  correctIndex: number
  isCorrect: boolean
  explanation: string
}

export interface DiagnosticSummary {
  completedAt: string
  overallCorrect: number
  overallTotal: number
  sections: Record<DiagnosticSectionKey, { correct: number; total: number }>
  /** Present when the quiz was completed with a build that stores item-level data */
  questionResults?: DiagnosticQuestionResult[]
}

export type AnkiStatus = 'selected' | 'none' | 'undecided' | ''

export interface UserProfile {
  name: string
  studyStatus: StudyStatus | ''
  hoursPerDay: number
  fullTimeStudying: boolean
  targetScore: number
  baselineScore: number | null
  /** True when the student has not taken a scored practice test yet */
  baselineUnknown: boolean
  examDate: string
  /** Derived from selected weekdays; kept for older calendar-event data */
  studyDays: number[]
  /** Preferred local study window, minutes from midnight */
  preferredStudyStartMin: number
  preferredStudyEndMin: number
  /** iOS-style calendar to-dos marking days you can study */
  studyCalendarEvents: StudyCalendarEvent[]
  /** Dashboard calendar — daily MCAT tasks with checkboxes */
  studyDayTodos: StudyDayTodo[]
  resources: string[]
  /** True when the student has not chosen prep resources yet */
  resourcesUndecided: boolean
  /** When "Other" is in resources, user-specified source name */
  resourceOtherDetail: string
  ankiDecks: string[]
  ankiStatus: AnkiStatus
  weakSections: string[]
  /** True when the student wants a diagnostic to identify weak sections */
  weakSectionsUnknown: boolean
  /** Set when user imports a diagnostic report PDF from onboarding */
  diagnosticReportPdfName: string
  /** Full-report analysis from imported PDF (Gemini), if generated */
  importedDiagnosticReport: ImportedDiagnosticReport | null
  /** Latest mini-diagnostic results (10 Q), if completed */
  diagnosticSummary: DiagnosticSummary | null
  /** Last practice PDF “AI analytics” run (heuristic until backend model) */
  lastAiAnalytics: AiAnalyticsSnapshot | null
  /** Burnout signals this student chose to track (ids from BURNOUT_SIGNALS) */
  trackedBurnoutSignalIds: string[]
  /** AI journal entries — local only; used for pattern notes, not a score */
  aiJournalEntries: AiJournalEntry[]
  /** True after the student finishes the questionnaire at least once */
  onboardingComplete: boolean
}

export const defaultProfile: UserProfile = {
  name: '',
  studyStatus: '',
  hoursPerDay: 4,
  fullTimeStudying: true,
  targetScore: 515,
  baselineScore: null,
  baselineUnknown: true,
  examDate: '',
  studyDays: [],
  preferredStudyStartMin: 8 * 60,
  preferredStudyEndMin: 22 * 60,
  studyCalendarEvents: [],
  studyDayTodos: [],
  resources: [],
  resourcesUndecided: false,
  resourceOtherDetail: '',
  ankiDecks: [],
  ankiStatus: '',
  weakSections: [],
  weakSectionsUnknown: false,
  diagnosticReportPdfName: '',
  importedDiagnosticReport: null,
  diagnosticSummary: null,
  lastAiAnalytics: null,
  trackedBurnoutSignalIds: [],
  aiJournalEntries: [],
  onboardingComplete: false,
}

export function studyDaysFromCalendarEvents(
  events: StudyCalendarEvent[],
): number[] {
  const s = new Set<number>()
  for (const e of events) {
    const [y, mo, d] = e.date.split('-').map(Number)
    if (!y || !mo || !d) continue
    s.add(new Date(y, mo - 1, d).getDay())
  }
  return [...s].sort((a, b) => a - b)
}

export function formatBaselineScore(
  score: number | null | undefined,
  unknown = false,
): string {
  if (unknown || score == null) return 'Unknown'
  return String(score)
}

export function minutesToTimeInput(total: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(total)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function timeInputToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const h = Number(match[1])
  const m = Number(match[2])
  if (!Number.isInteger(h) || !Number.isInteger(m) || h > 23 || m > 59) return null
  return h * 60 + m
}
