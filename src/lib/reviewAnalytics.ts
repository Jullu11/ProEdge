import type {
  AttemptItem,
  ReviewStore,
  TopicMastery,
} from '../types/review'
import { MASTERY_MIN_CONFIDENT_CORRECT } from '../types/review'
import { latestItemsByQuestion } from './reviewAttempts'

export type ReviewAnalytics = {
  originalAccuracy: number | null
  reviewAccuracy: number | null
  originalCorrect: number
  originalTotal: number
  reviewCorrect: number
  reviewTotal: number
  confidentShare: number | null
  guessedShare: number | null
  avgOriginalTimeMs: number | null
  avgReviewTimeMs: number | null
  retention: number | null
  recurringMistakes: { category: string; count: number }[]
  topicMastery: TopicMastery[]
  dueCount: number
}

function pct(n: number, d: number): number | null {
  if (d <= 0) return null
  return Math.round((n / d) * 100)
}

function avg(values: number[]): number | null {
  if (!values.length) return null
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length)
}

export function topicIsMastered(mastery: {
  independentConfidentCorrect: number
  sessionCount: number
}): boolean {
  return (
    mastery.independentConfidentCorrect >= MASTERY_MIN_CONFIDENT_CORRECT &&
    mastery.sessionCount > 1
  )
}

export function buildTopicMastery(store: ReviewStore): TopicMastery[] {
  const originals = latestItemsByQuestion(store.attempts)
  const byTopic = new Map<string, TopicMastery>()

  for (const item of originals) {
    const current = byTopic.get(item.topic) ?? {
      topic: item.topic,
      sectionKey: item.sectionKey,
      originalCorrect: 0,
      originalTotal: 0,
      independentConfidentCorrect: 0,
      independentReviews: 0,
      sessionCount: 0,
      mastered: false,
    }
    current.originalTotal += 1
    if (item.isCorrect) current.originalCorrect += 1
    byTopic.set(item.topic, current)
  }

  const sessionsByTopic = new Map<string, Set<string>>()

  for (const session of store.sessions) {
    for (const review of session.items) {
      if (!review.submittedAt || review.isCorrect === null) continue
      const source = originals.find(
        (it) => it.sourceQuestionId === review.sourceQuestionId,
      )
      if (!source) continue
      const current = byTopic.get(source.topic)
      if (!current) continue
      current.independentReviews += 1
      if (review.isCorrect && review.confidence === 'confident') {
        current.independentConfidentCorrect += 1
      }
      const set = sessionsByTopic.get(source.topic) ?? new Set<string>()
      set.add(session.id)
      sessionsByTopic.set(source.topic, set)
    }
  }

  return [...byTopic.values()].map((row) => {
    const sessionCount = sessionsByTopic.get(row.topic)?.size ?? 0
    const next = { ...row, sessionCount }
    return { ...next, mastered: topicIsMastered(next) }
  })
}

export function buildReviewAnalytics(
  store: ReviewStore,
  nowIso = new Date().toISOString(),
): ReviewAnalytics {
  const originals = latestItemsByQuestion(store.attempts)
  const originalCorrect = originals.filter((i) => i.isCorrect).length
  const originalTimes = originals
    .map((i) => i.timeMs)
    .filter((n): n is number => n != null)

  const submitted = store.sessions.flatMap((s) =>
    s.items.filter((i) => i.submittedAt && i.isCorrect !== null),
  )
  const reviewCorrect = submitted.filter((i) => i.isCorrect).length
  const reviewTimes = submitted
    .map((i) => i.timeMs)
    .filter((n): n is number => n != null)
  const withConfidence = submitted.filter((i) => i.confidence)
  const confident = withConfidence.filter((i) => i.confidence === 'confident')
  const guessed = withConfidence.filter((i) => i.confidence === 'guessed')

  const originallyWrong = originals.filter((i) => !i.isCorrect)
  const laterCorrect = originallyWrong.filter((item) =>
    submitted.some(
      (r) => r.sourceQuestionId === item.sourceQuestionId && r.isCorrect,
    ),
  )

  const counts = new Map<string, number>()
  for (const entry of store.errorLog) {
    counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1)
  }

  return {
    originalAccuracy: pct(originalCorrect, originals.length),
    reviewAccuracy: pct(reviewCorrect, submitted.length),
    originalCorrect,
    originalTotal: originals.length,
    reviewCorrect,
    reviewTotal: submitted.length,
    confidentShare: pct(confident.length, withConfidence.length),
    guessedShare: pct(guessed.length, withConfidence.length),
    avgOriginalTimeMs: avg(originalTimes),
    avgReviewTimeMs: avg(reviewTimes),
    retention: pct(laterCorrect.length, originallyWrong.length),
    recurringMistakes: [...counts.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    topicMastery: buildTopicMastery(store),
    dueCount: store.srsCards.filter((c) => c.dueAt <= nowIso).length,
  }
}

export function recommendConcepts(store: ReviewStore): {
  topic: string
  reason: string
}[] {
  const recs: { topic: string; reason: string }[] = []
  const originals = latestItemsByQuestion(store.attempts)
  const missed = originals.filter((i) => !i.isCorrect)
  const byTopic = new Map<string, AttemptItem[]>()
  for (const item of missed) {
    const list = byTopic.get(item.topic) ?? []
    list.push(item)
    byTopic.set(item.topic, list)
  }
  for (const [topic, items] of byTopic) {
    recs.push({
      topic,
      reason: `${items.length} original miss${items.length === 1 ? '' : 'es'} in ${topic}`,
    })
  }
  const mastery = buildTopicMastery(store).filter((t) => !t.mastered)
  for (const row of mastery) {
    if (recs.some((r) => r.topic === row.topic)) continue
    if (row.independentReviews > 0) {
      recs.push({
        topic: row.topic,
        reason: 'Needs more independent confident reviews before mastery',
      })
    }
  }
  return recs.slice(0, 8)
}
