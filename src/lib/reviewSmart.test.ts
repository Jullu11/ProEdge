import { describe, expect, it } from 'vitest'
import { emptyReviewStore } from '../types/review'
import { DEFAULT_REVIEW_FILTERS } from '../types/review'
import {
  addAttempt,
  originalScoresUnchanged,
  startReviewSession,
  submitReviewItem,
} from './reviewStore'
import { filterReviewQueue } from './reviewFilters'
import { classifyUnderstanding } from './reviewClassify'
import { nextInterval, seedSrsCard } from './reviewSrs'
import { buildReviewAnalytics, topicIsMastered } from './reviewAnalytics'
import type { PracticeAttempt } from '../types/review'

function sampleAttempt(): PracticeAttempt {
  return {
    id: 'attempt-1',
    source: 'mini_diagnostic',
    completedAt: '2026-01-01T00:00:00.000Z',
    overallCorrect: 1,
    overallTotal: 2,
    items: [
      {
        id: 'item-correct',
        sourceQuestionId: 'mini_diagnostic:1',
        source: 'mini_diagnostic',
        prompt: 'Work question',
        choices: ['A', 'B', 'C', 'D'],
        selectedIndex: 1,
        correctIndex: 1,
        isCorrect: true,
        explanation: 'Work can still occur.',
        sectionKey: 'chemPhys',
        sectionShort: 'CHEM / PHYS',
        sectionTitle: 'Chem',
        topic: 'Thermodynamics and work',
        timeMs: 20_000,
        flagged: false,
        eliminatedIndexes: [],
        confidence: 'confident',
      },
      {
        id: 'item-miss',
        sourceQuestionId: 'mini_diagnostic:6',
        source: 'mini_diagnostic',
        prompt: 'ETC location',
        choices: ['A', 'B', 'C', 'D'],
        selectedIndex: 0,
        correctIndex: 1,
        isCorrect: false,
        explanation: 'Inner mitochondrial membrane.',
        sectionKey: 'bioBiochem',
        sectionShort: 'BIO / BIOCHEM',
        sectionTitle: 'Bio',
        topic: 'Oxidative phosphorylation',
        timeMs: 120_000,
        flagged: true,
        eliminatedIndexes: [3],
        confidence: 'guessed',
      },
    ],
  }
}

describe('Smart Review core rules', () => {
  it('filters originally incorrect and flagged items', () => {
    const store = addAttempt(emptyReviewStore(), sampleAttempt())
    const missed = filterReviewQueue(store, {
      ...DEFAULT_REVIEW_FILTERS,
      originalCorrectness: 'incorrect',
    })
    expect(missed).toHaveLength(1)
    expect(missed[0]?.sourceQuestionId).toBe('mini_diagnostic:6')

    const flagged = filterReviewQueue(store, {
      ...DEFAULT_REVIEW_FILTERS,
      flaggedOnly: true,
    })
    expect(flagged).toHaveLength(1)
  })

  it('classifies lucky guesses and knowledge gaps', () => {
    expect(classifyUnderstanding(true, 'guessed')).toBe('lucky_guess')
    expect(classifyUnderstanding(true, 'confident')).toBe('genuine')
    expect(classifyUnderstanding(false, 'confident')).toBe(
      'incorrect_reasoning',
    )
    expect(classifyUnderstanding(false, 'unsure')).toBe('knowledge_gap')
  })

  it('seeds SRS at 1/3/7 days and resets after a miss', () => {
    expect(
      seedSrsCard('q', false, 'guessed', '2026-01-01T00:00:00.000Z')
        .intervalDays,
    ).toBe(1)
    expect(
      seedSrsCard('q', true, 'unsure', '2026-01-01T00:00:00.000Z').intervalDays,
    ).toBe(3)
    expect(
      seedSrsCard('q', true, 'confident', '2026-01-01T00:00:00.000Z')
        .intervalDays,
    ).toBe(7)

    const card = seedSrsCard('q', true, 'confident', '2026-01-01T00:00:00.000Z')
    expect(nextInterval(card, false, 'confident').intervalDays).toBe(1)
  })

  it('does not treat a single original correct as mastery', () => {
    expect(
      topicIsMastered({ independentConfidentCorrect: 1, sessionCount: 1 }),
    ).toBe(false)
    expect(
      topicIsMastered({ independentConfidentCorrect: 3, sessionCount: 2 }),
    ).toBe(true)
  })

  it('keeps original attempts immutable after a review submit', () => {
    const before = addAttempt(emptyReviewStore(), sampleAttempt())
    const started = startReviewSession(before, ['item-miss'], 'blind')
    const session = started.session
    const reviewItem = session.items[0]!
    expect(reviewItem.revealed).toBe(false)

    const after = submitReviewItem(started.store, session.id, reviewItem.id, {
      selectedIndex: 1,
      confidence: 'unsure',
      reasoning: 'I was choosing between membrane locations.',
      timeMs: 15_000,
      submittedAt: '2026-01-02T00:00:00.000Z',
    })

    expect(originalScoresUnchanged(before, after)).toBe(true)
    expect(after.attempts[0]?.items[1]?.selectedIndex).toBe(0)
    expect(after.sessions[0]?.items[0]?.isCorrect).toBe(true)
    expect(after.errorLog.length).toBeGreaterThan(0)

    const analytics = buildReviewAnalytics(after, '2026-01-10T00:00:00.000Z')
    expect(analytics.originalAccuracy).toBe(50)
    expect(analytics.reviewAccuracy).toBe(100)
    expect(analytics.topicMastery.every((t) => !t.mastered)).toBe(true)
  })
})
