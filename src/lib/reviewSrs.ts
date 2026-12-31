import type { ConfidenceLevel, SrsCard } from '../types/review'
import { SRS_SEED_INTERVALS } from '../types/review'
import { addDaysIso } from './reviewIds'

export function seedIntervalDays(
  isCorrect: boolean,
  confidence: ConfidenceLevel | null,
): { intervalIndex: number; intervalDays: number } {
  if (!isCorrect || confidence === 'guessed') {
    return { intervalIndex: 0, intervalDays: SRS_SEED_INTERVALS[0] }
  }
  if (confidence === 'unsure' || confidence === null) {
    return { intervalIndex: 1, intervalDays: SRS_SEED_INTERVALS[1] }
  }
  return { intervalIndex: 2, intervalDays: SRS_SEED_INTERVALS[2] }
}

export function nextInterval(
  card: SrsCard,
  isCorrect: boolean,
  confidence: ConfidenceLevel | null,
): { intervalIndex: number; intervalDays: number } {
  if (!isCorrect || confidence === 'guessed') {
    return { intervalIndex: 0, intervalDays: SRS_SEED_INTERVALS[0] }
  }
  if (confidence === 'unsure') {
    const days = Math.max(1, Math.round(card.intervalDays * 1.2))
    return { intervalIndex: card.intervalIndex, intervalDays: days }
  }
  const nextIndex = Math.min(
    card.intervalIndex + 1,
    SRS_SEED_INTERVALS.length - 1,
  )
  if (card.intervalIndex < SRS_SEED_INTERVALS.length - 1) {
    return {
      intervalIndex: nextIndex,
      intervalDays: SRS_SEED_INTERVALS[nextIndex]!,
    }
  }
  return {
    intervalIndex: card.intervalIndex + 1,
    intervalDays: Math.round(card.intervalDays * 2),
  }
}

export function seedSrsCard(
  sourceQuestionId: string,
  isCorrect: boolean,
  confidence: ConfidenceLevel | null,
  completedAt: string,
): SrsCard {
  const seed = seedIntervalDays(isCorrect, confidence)
  return {
    sourceQuestionId,
    dueAt: addDaysIso(completedAt, seed.intervalDays),
    intervalIndex: seed.intervalIndex,
    intervalDays: seed.intervalDays,
    lastResult: isCorrect ? 'correct' : 'incorrect',
    lastConfidence: confidence,
    independentCorrectCount: 0,
    independentReviewCount: 0,
    lastReviewedAt: null,
  }
}

export function applyIndependentReview(
  card: SrsCard,
  isCorrect: boolean,
  confidence: ConfidenceLevel | null,
  reviewedAt: string,
): SrsCard {
  const next = nextInterval(card, isCorrect, confidence)
  const confidentCorrect = isCorrect && confidence === 'confident'
  return {
    ...card,
    dueAt: addDaysIso(reviewedAt, next.intervalDays),
    intervalIndex: next.intervalIndex,
    intervalDays: next.intervalDays,
    lastResult: isCorrect ? 'correct' : 'incorrect',
    lastConfidence: confidence,
    independentCorrectCount:
      card.independentCorrectCount + (confidentCorrect ? 1 : 0),
    independentReviewCount: card.independentReviewCount + 1,
    lastReviewedAt: reviewedAt,
  }
}

export function upsertSrsCard(cards: SrsCard[], next: SrsCard): SrsCard[] {
  const idx = cards.findIndex(
    (c) => c.sourceQuestionId === next.sourceQuestionId,
  )
  if (idx === -1) return [...cards, next]
  const copy = [...cards]
  copy[idx] = next
  return copy
}
