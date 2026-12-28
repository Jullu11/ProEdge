import type { DiagnosticSectionKey } from './profile'

export type ConfidenceLevel = 'confident' | 'unsure' | 'guessed'

export type ErrorCategory =
  | 'content_gap'
  | 'recall'
  | 'application'
  | 'passage'
  | 'misreading'
  | 'calculation'
  | 'timing'
  | 'guessing'
  | 'overthinking'

export type PracticeSource = 'mini_diagnostic' | 'cars_practice' | 'mini_exam'

export type ReviewMode = 'blind' | 'standard'

export type UnderstandingLabel =
  | 'genuine'
  | 'lucky_guess'
  | 'incorrect_reasoning'
  | 'knowledge_gap'

export type AttemptItem = {
  id: string
  sourceQuestionId: string
  source: PracticeSource
  prompt: string
  passage?: string
  choices: [string, string, string, string]
  selectedIndex: number
  correctIndex: number
  isCorrect: boolean
  explanation: string
  sectionKey: DiagnosticSectionKey
  sectionShort: string
  sectionTitle: string
  topic: string
  timeMs: number | null
  flagged: boolean
  eliminatedIndexes: number[]
  confidence: ConfidenceLevel | null
}

export type PracticeAttempt = {
  id: string
  source: PracticeSource
  completedAt: string
  overallCorrect: number
  overallTotal: number
  items: AttemptItem[]
}

export type ReviewItemAttempt = {
  id: string
  sessionId: string
  attemptItemId: string
  sourceQuestionId: string
  selectedIndex: number | null
  isCorrect: boolean | null
  confidence: ConfidenceLevel | null
  reasoning: string
  errorCategory: ErrorCategory | null
  timeMs: number | null
  revealed: boolean
  submittedAt: string | null
  understanding: UnderstandingLabel | null
  eliminatedIndexes: number[]
}

export type ReviewSession = {
  id: string
  mode: ReviewMode
  startedAt: string
  completedAt: string | null
  itemIds: string[]
  currentIndex: number
  items: ReviewItemAttempt[]
}

export type ErrorLogEntry = {
  id: string
  attemptItemId: string
  sourceQuestionId: string
  category: ErrorCategory
  notes: string
  topic: string
  sectionKey: DiagnosticSectionKey
  createdAt: string
  reviewItemAttemptId: string | null
}

export type SrsCard = {
  sourceQuestionId: string
  dueAt: string
  intervalIndex: number
  intervalDays: number
  lastResult: 'correct' | 'incorrect' | null
  lastConfidence: ConfidenceLevel | null
  independentCorrectCount: number
  independentReviewCount: number
  lastReviewedAt: string | null
}

export type TopicMastery = {
  topic: string
  sectionKey: DiagnosticSectionKey
  originalCorrect: number
  originalTotal: number
  independentConfidentCorrect: number
  independentReviews: number
  sessionCount: number
  mastered: boolean
}

export type ReviewStore = {
  attempts: PracticeAttempt[]
  sessions: ReviewSession[]
  errorLog: ErrorLogEntry[]
  srsCards: SrsCard[]
}

export type ReviewFilters = {
  originalCorrectness: 'any' | 'correct' | 'incorrect'
  flaggedOnly: boolean
  lowConfidenceOnly: boolean
  slowOnly: boolean
  sectionKey: DiagnosticSectionKey | 'any'
  topic: string | 'any'
  reviewPerformance: 'any' | 'never' | 'missed' | 'correct'
  dueOnly: boolean
}

export const ERROR_CATEGORY_LABELS: Record<ErrorCategory, string> = {
  content_gap: 'Content gap',
  recall: 'Recall error',
  application: 'Application error',
  passage: 'Passage interpretation',
  misreading: 'Misreading',
  calculation: 'Calculation error',
  timing: 'Timing',
  guessing: 'Guessing',
  overthinking: 'Overthinking',
}

export const CONFIDENCE_LABELS: Record<ConfidenceLevel, string> = {
  confident: 'Confident',
  unsure: 'Unsure',
  guessed: 'Guessed',
}

export const DEFAULT_REVIEW_FILTERS: ReviewFilters = {
  originalCorrectness: 'any',
  flaggedOnly: false,
  lowConfidenceOnly: false,
  slowOnly: false,
  sectionKey: 'any',
  topic: 'any',
  reviewPerformance: 'any',
  dueOnly: false,
}

export const SRS_SEED_INTERVALS = [1, 3, 7] as const
export const MASTERY_MIN_CONFIDENT_CORRECT = 3
export const SLOW_TIME_MS = 90_000

export function emptyReviewStore(): ReviewStore {
  return { attempts: [], sessions: [], errorLog: [], srsCards: [] }
}
