import { createContext } from 'react'
import type {
  ConfidenceLevel,
  ErrorCategory,
  PracticeAttempt,
  ReviewMode,
  ReviewSession,
  ReviewStore,
} from '../types/review'

export type ReviewContextValue = {
  store: ReviewStore
  recordAttempt: (attempt: PracticeAttempt) => PracticeAttempt
  startSession: (itemIds: string[], mode: ReviewMode) => ReviewSession
  setMode: (sessionId: string, mode: ReviewMode) => void
  setCurrentIndex: (sessionId: string, index: number) => void
  submitItem: (
    sessionId: string,
    reviewItemId: string,
    input: {
      selectedIndex: number
      confidence: ConfidenceLevel | null
      reasoning: string
      timeMs: number | null
      errorCategory?: ErrorCategory | null
    },
  ) => void
  updateError: (
    entryId: string,
    patch: { category?: ErrorCategory; notes?: string },
  ) => void
}

export const ReviewContext = createContext<ReviewContextValue | null>(null)
