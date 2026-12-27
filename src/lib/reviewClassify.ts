import type {
  ConfidenceLevel,
  ErrorCategory,
  UnderstandingLabel,
} from '../types/review'

export function classifyUnderstanding(
  isCorrect: boolean,
  confidence: ConfidenceLevel | null,
): UnderstandingLabel {
  if (isCorrect) {
    if (confidence === 'confident' || confidence === null) return 'genuine'
    return 'lucky_guess'
  }
  if (confidence === 'confident') return 'incorrect_reasoning'
  return 'knowledge_gap'
}

export function suggestErrorCategory(input: {
  isCorrect: boolean
  confidence: ConfidenceLevel | null
  timeMs: number | null
  sectionKey: string
  understanding: UnderstandingLabel
}): ErrorCategory | null {
  if (input.isCorrect && input.understanding === 'genuine') return null
  if (input.confidence === 'guessed' || input.understanding === 'lucky_guess') {
    return 'guessing'
  }
  if (input.timeMs != null && input.timeMs >= 90_000 && !input.isCorrect) {
    return 'timing'
  }
  if (input.understanding === 'incorrect_reasoning') return 'overthinking'
  if (input.sectionKey === 'cars') return 'passage'
  if (!input.isCorrect) return 'content_gap'
  return 'guessing'
}
