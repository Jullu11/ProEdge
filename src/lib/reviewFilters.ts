import type {
  AttemptItem,
  ReviewFilters,
  ReviewStore,
  SrsCard,
} from '../types/review'
import { SLOW_TIME_MS } from '../types/review'
import { isDue } from './reviewIds'
import { latestItemsByQuestion } from './reviewAttempts'

function latestReviewCorrect(
  store: ReviewStore,
  sourceQuestionId: string,
): boolean | null {
  let latest: { submittedAt: string; isCorrect: boolean } | null = null
  for (const session of store.sessions) {
    for (const item of session.items) {
      if (item.sourceQuestionId !== sourceQuestionId) continue
      if (!item.submittedAt || item.isCorrect === null) continue
      if (!latest || item.submittedAt > latest.submittedAt) {
        latest = { submittedAt: item.submittedAt, isCorrect: item.isCorrect }
      }
    }
  }
  return latest?.isCorrect ?? null
}

function cardFor(
  store: ReviewStore,
  sourceQuestionId: string,
): SrsCard | undefined {
  return store.srsCards.find((c) => c.sourceQuestionId === sourceQuestionId)
}

export function itemMatchesFilters(
  item: AttemptItem,
  store: ReviewStore,
  filters: ReviewFilters,
  nowIso = new Date().toISOString(),
): boolean {
  if (filters.originalCorrectness === 'correct' && !item.isCorrect) return false
  if (filters.originalCorrectness === 'incorrect' && item.isCorrect)
    return false
  if (filters.flaggedOnly && !item.flagged) return false
  if (
    filters.lowConfidenceOnly &&
    item.confidence !== 'unsure' &&
    item.confidence !== 'guessed'
  ) {
    return false
  }
  if (filters.slowOnly && (item.timeMs == null || item.timeMs < SLOW_TIME_MS)) {
    return false
  }
  if (filters.sectionKey !== 'any' && item.sectionKey !== filters.sectionKey) {
    return false
  }
  if (filters.topic !== 'any' && item.topic !== filters.topic) return false

  const reviewCorrect = latestReviewCorrect(store, item.sourceQuestionId)
  if (filters.reviewPerformance === 'never' && reviewCorrect !== null)
    return false
  if (filters.reviewPerformance === 'missed' && reviewCorrect !== false)
    return false
  if (filters.reviewPerformance === 'correct' && reviewCorrect !== true)
    return false

  if (filters.dueOnly) {
    const card = cardFor(store, item.sourceQuestionId)
    if (!card || !isDue(card.dueAt, nowIso)) return false
  }
  return true
}

export function filterReviewQueue(
  store: ReviewStore,
  filters: ReviewFilters,
  nowIso = new Date().toISOString(),
): AttemptItem[] {
  return latestItemsByQuestion(store.attempts).filter((item) =>
    itemMatchesFilters(item, store, filters, nowIso),
  )
}

export function availableTopics(store: ReviewStore): string[] {
  const topics = new Set(
    latestItemsByQuestion(store.attempts).map((item) => item.topic),
  )
  return [...topics].sort((a, b) => a.localeCompare(b))
}
