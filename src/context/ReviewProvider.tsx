import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type {
  ConfidenceLevel,
  ErrorCategory,
  PracticeAttempt,
  ReviewMode,
  ReviewStore,
} from '../types/review'
import { emptyReviewStore } from '../types/review'
import { migrateLegacyDiagnostic } from '../lib/reviewAttempts'
import {
  addAttempt,
  loadReviewStore,
  patchErrorLog,
  saveReviewStore,
  setSessionMode,
  startReviewSession,
  submitReviewItem,
  updateSession,
} from '../lib/reviewStore'
import { saveReviewAttemptRemote } from '../lib/api'
import { useAuth } from './useAuth'
import { ReviewContext } from './review-context'
import { profileStorageKey } from '../lib/localSession'
import type { UserProfile } from '../types/profile'

function diagnosticFromStoredProfile(email: string): {
  results: NonNullable<UserProfile['diagnosticSummary']>['questionResults']
  completedAt: string | undefined
} {
  try {
    const raw = localStorage.getItem(profileStorageKey(email))
    if (!raw) return { results: undefined, completedAt: undefined }
    const parsed = JSON.parse(raw) as UserProfile
    return {
      results: parsed.diagnosticSummary?.questionResults,
      completedAt: parsed.diagnosticSummary?.completedAt,
    }
  } catch {
    return { results: undefined, completedAt: undefined }
  }
}

function loadStoreWithLegacy(
  results: NonNullable<UserProfile['diagnosticSummary']>['questionResults'],
  completedAt: string | undefined,
): ReviewStore {
  const loaded = loadReviewStore()
  if (!results?.length) return loaded
  if (loaded.attempts.some((a) => a.source === 'mini_diagnostic')) return loaded
  return addAttempt(
    loaded,
    migrateLegacyDiagnostic(results, completedAt ?? new Date().toISOString()),
  )
}

export function ReviewProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userEmail = user?.email?.trim().toLowerCase() ?? null
  const [store, setStore] = useState<ReviewStore>(() => {
    if (!userEmail) return emptyReviewStore()
    const diagnostic = diagnosticFromStoredProfile(userEmail)
    return loadStoreWithLegacy(diagnostic.results, diagnostic.completedAt)
  })
  const [hydratedEmail, setHydratedEmail] = useState<string | null>(userEmail)

  useEffect(() => {
    if (!userEmail) {
      setStore(emptyReviewStore())
      setHydratedEmail(null)
      return
    }
    const diagnostic = diagnosticFromStoredProfile(userEmail)
    setStore(loadStoreWithLegacy(diagnostic.results, diagnostic.completedAt))
    setHydratedEmail(userEmail)
  }, [userEmail])

  useEffect(() => {
    if (!userEmail || hydratedEmail !== userEmail) return
    saveReviewStore(store)
  }, [store, userEmail, hydratedEmail])

  const recordAttempt = useCallback((attempt: PracticeAttempt) => {
    setStore((prev) => addAttempt(prev, attempt))
    saveReviewAttemptRemote(attempt).catch((err) =>
      console.warn('[ProEdge] Failed to sync review attempt:', err),
    )
    return attempt
  }, [])

  const startSession = useCallback((itemIds: string[], mode: ReviewMode) => {
    let created = startReviewSession(emptyReviewStore(), itemIds, mode)
    setStore((prev) => {
      created = startReviewSession(prev, itemIds, mode)
      return created.store
    })
    return created.session
  }, [])

  const setMode = useCallback((sessionId: string, mode: ReviewMode) => {
    setStore((prev) => setSessionMode(prev, sessionId, mode))
  }, [])

  const setCurrentIndex = useCallback((sessionId: string, index: number) => {
    setStore((prev) =>
      updateSession(prev, sessionId, (session) => ({
        ...session,
        currentIndex: Math.max(
          0,
          Math.min(index, Math.max(session.itemIds.length - 1, 0)),
        ),
      })),
    )
  }, [])

  const submitItem = useCallback(
    (
      sessionId: string,
      reviewItemId: string,
      input: {
        selectedIndex: number
        confidence: ConfidenceLevel | null
        reasoning: string
        timeMs: number | null
        errorCategory?: ErrorCategory | null
      },
    ) => {
      setStore((prev) => submitReviewItem(prev, sessionId, reviewItemId, input))
    },
    [],
  )

  const updateError = useCallback(
    (entryId: string, patch: { category?: ErrorCategory; notes?: string }) => {
      setStore((prev) => patchErrorLog(prev, entryId, patch))
    },
    [],
  )

  const value = useMemo(
    () => ({
      store,
      recordAttempt,
      startSession,
      setMode,
      setCurrentIndex,
      submitItem,
      updateError,
    }),
    [
      store,
      recordAttempt,
      startSession,
      setMode,
      setCurrentIndex,
      submitItem,
      updateError,
    ],
  )

  return (
    <ReviewContext.Provider value={value}>{children}</ReviewContext.Provider>
  )
}
