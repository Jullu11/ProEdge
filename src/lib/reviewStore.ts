import type {
  AttemptItem,
  ConfidenceLevel,
  ErrorCategory,
  ErrorLogEntry,
  PracticeAttempt,
  ReviewItemAttempt,
  ReviewMode,
  ReviewSession,
  ReviewStore,
} from '../types/review'
import { emptyReviewStore } from '../types/review'
import { classifyUnderstanding, suggestErrorCategory } from './reviewClassify'
import { newReviewId } from './reviewIds'
import { applyIndependentReview, seedSrsCard, upsertSrsCard } from './reviewSrs'
import {
  claimLegacyUserData,
  currentUserEmail,
  reviewStorageKey,
} from './localSession'

function activeReviewKey(): string | null {
  const email = currentUserEmail()
  if (!email) return null
  claimLegacyUserData(email)
  return reviewStorageKey(email)
}

export function loadReviewStore(): ReviewStore {
  try {
    const key = activeReviewKey()
    if (!key) return emptyReviewStore()
    const raw = localStorage.getItem(key)
    if (!raw) return emptyReviewStore()
    const parsed = JSON.parse(raw) as Partial<ReviewStore>
    return {
      attempts: parsed.attempts ?? [],
      sessions: parsed.sessions ?? [],
      errorLog: parsed.errorLog ?? [],
      srsCards: parsed.srsCards ?? [],
    }
  } catch {
    return emptyReviewStore()
  }
}

export function saveReviewStore(store: ReviewStore): void {
  const key = activeReviewKey()
  if (!key) return
  localStorage.setItem(key, JSON.stringify(store))
}

export function addAttempt(
  store: ReviewStore,
  attempt: PracticeAttempt,
): ReviewStore {
  let srsCards = store.srsCards
  for (const item of attempt.items) {
    const existing = srsCards.find(
      (c) => c.sourceQuestionId === item.sourceQuestionId,
    )
    if (existing?.lastReviewedAt) continue
    srsCards = upsertSrsCard(
      srsCards,
      seedSrsCard(
        item.sourceQuestionId,
        item.isCorrect,
        item.confidence,
        attempt.completedAt,
      ),
    )
  }
  return {
    ...store,
    attempts: [...store.attempts, attempt],
    srsCards,
  }
}

export function startReviewSession(
  store: ReviewStore,
  itemIds: string[],
  mode: ReviewMode,
  startedAt = new Date().toISOString(),
): { store: ReviewStore; session: ReviewSession } {
  const sessionId = newReviewId('session')
  const items: ReviewItemAttempt[] = itemIds.map((attemptItemId) => {
    const source = findAttemptItem(store, attemptItemId)
    return {
      id: newReviewId('ritem'),
      sessionId,
      attemptItemId,
      sourceQuestionId: source?.sourceQuestionId ?? attemptItemId,
      selectedIndex: null,
      isCorrect: null,
      confidence: null,
      reasoning: '',
      errorCategory: null,
      timeMs: null,
      revealed: mode === 'standard',
      submittedAt: null,
      understanding: null,
      eliminatedIndexes: [],
    }
  })
  const session: ReviewSession = {
    id: sessionId,
    mode,
    startedAt,
    completedAt: null,
    itemIds,
    currentIndex: 0,
    items,
  }
  return {
    session,
    store: { ...store, sessions: [...store.sessions, session] },
  }
}

export function findAttemptItem(
  store: ReviewStore,
  attemptItemId: string,
): AttemptItem | null {
  for (const attempt of store.attempts) {
    const item = attempt.items.find((it) => it.id === attemptItemId)
    if (item) return item
  }
  return null
}

export function updateSession(
  store: ReviewStore,
  sessionId: string,
  updater: (session: ReviewSession) => ReviewSession,
): ReviewStore {
  return {
    ...store,
    sessions: store.sessions.map((s) => (s.id === sessionId ? updater(s) : s)),
  }
}

export function setSessionMode(
  store: ReviewStore,
  sessionId: string,
  mode: ReviewMode,
): ReviewStore {
  return updateSession(store, sessionId, (session) => ({
    ...session,
    mode,
    items: session.items.map((item) =>
      item.submittedAt
        ? item
        : { ...item, revealed: mode === 'standard' },
    ),
  }))
}

export function submitReviewItem(
  store: ReviewStore,
  sessionId: string,
  reviewItemId: string,
  input: {
    selectedIndex: number
    confidence: ConfidenceLevel | null
    reasoning: string
    timeMs: number | null
    errorCategory?: ErrorCategory | null
    submittedAt?: string
  },
): ReviewStore {
  const submittedAt = input.submittedAt ?? new Date().toISOString()
  const session = store.sessions.find((s) => s.id === sessionId)
  if (!session) return store
  const reviewItem = session.items.find((i) => i.id === reviewItemId)
  if (!reviewItem) return store
  const original = findAttemptItem(store, reviewItem.attemptItemId)
  if (!original) return store

  const isCorrect = input.selectedIndex === original.correctIndex
  const understanding = classifyUnderstanding(isCorrect, input.confidence)
  const suggested = suggestErrorCategory({
    isCorrect,
    confidence: input.confidence,
    timeMs: input.timeMs,
    sectionKey: original.sectionKey,
    understanding,
  })
  const errorCategory = input.errorCategory ?? suggested

  let next = updateSession(store, sessionId, (s) => {
    const items = s.items.map((item) =>
      item.id === reviewItemId
        ? {
            ...item,
            selectedIndex: input.selectedIndex,
            isCorrect,
            confidence: input.confidence,
            reasoning: input.reasoning,
            errorCategory,
            timeMs: input.timeMs,
            revealed: true,
            submittedAt,
            understanding,
          }
        : item,
    )
    const done = items.every((item) => item.submittedAt)
    return {
      ...s,
      items,
      completedAt: done ? submittedAt : s.completedAt,
    }
  })

  const existingCard = next.srsCards.find(
    (c) => c.sourceQuestionId === original.sourceQuestionId,
  )
  const card = existingCard
    ? applyIndependentReview(
        existingCard,
        isCorrect,
        input.confidence,
        submittedAt,
      )
    : applyIndependentReview(
        seedSrsCard(
          original.sourceQuestionId,
          original.isCorrect,
          original.confidence,
          submittedAt,
        ),
        isCorrect,
        input.confidence,
        submittedAt,
      )
  next = { ...next, srsCards: upsertSrsCard(next.srsCards, card) }

  if (errorCategory) {
    const entry: ErrorLogEntry = {
      id: newReviewId('err'),
      attemptItemId: original.id,
      sourceQuestionId: original.sourceQuestionId,
      category: errorCategory,
      notes: input.reasoning,
      topic: original.topic,
      sectionKey: original.sectionKey,
      createdAt: submittedAt,
      reviewItemAttemptId: reviewItemId,
    }
    next = { ...next, errorLog: [...next.errorLog, entry] }
  }

  return next
}

export function patchErrorLog(
  store: ReviewStore,
  entryId: string,
  patch: { category?: ErrorCategory; notes?: string },
): ReviewStore {
  return {
    ...store,
    errorLog: store.errorLog.map((entry) =>
      entry.id === entryId ? { ...entry, ...patch } : entry,
    ),
  }
}

export function originalScoresUnchanged(
  before: ReviewStore,
  after: ReviewStore,
): boolean {
  return JSON.stringify(before.attempts) === JSON.stringify(after.attempts)
}
