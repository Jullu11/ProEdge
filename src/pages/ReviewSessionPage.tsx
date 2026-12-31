import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { ReviewTutorPanel } from '../components/ReviewTutorPanel'
import { useReview } from '../context/useReview'
import { findAttemptItem } from '../lib/reviewStore'
import {
  CONFIDENCE_LABELS,
  ERROR_CATEGORY_LABELS,
  type AttemptItem,
  type ConfidenceLevel,
  type ErrorCategory,
  type ReviewItemAttempt,
  type ReviewSession,
} from '../types/review'

const LETTERS = ['A', 'B', 'C', 'D'] as const
const LEVELS: ConfidenceLevel[] = ['confident', 'unsure', 'guessed']
const CATEGORIES = Object.keys(ERROR_CATEGORY_LABELS) as ErrorCategory[]

export function ReviewSessionPage() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const { store, setMode, setCurrentIndex, submitItem, updateError } =
    useReview()
  const session = store.sessions.find((s) => s.id === sessionId)
  const current = session?.items[session.currentIndex]
  const original = current
    ? findAttemptItem(store, current.attemptItemId)
    : null

  if (!session || !current || !original) {
    return (
      <AppShell active="review">
        <main className="mx-auto max-w-3xl px-4 py-10">
          <p className="text-sm pe-muted">
            That review session is no longer available.
          </p>
          <button
            type="button"
            onClick={() => navigate('/review')}
            className="pe-btn pe-btn-primary mt-4 rounded-full px-5 py-2.5 text-sm"
          >
            Back to Smart Review
          </button>
        </main>
      </AppShell>
    )
  }

  return (
    <ReviewSessionBody
      key={current.id}
      session={session}
      current={current}
      original={original}
      latestErrorId={
        [...store.errorLog]
          .reverse()
          .find((e) => e.reviewItemAttemptId === current.id)?.id ?? null
      }
      latestErrorCategory={
        [...store.errorLog]
          .reverse()
          .find((e) => e.reviewItemAttemptId === current.id)?.category ?? null
      }
      onMode={setMode}
      onIndex={setCurrentIndex}
      onSubmit={submitItem}
      onError={updateError}
    />
  )
}

function ReviewSessionBody({
  session,
  current,
  original,
  latestErrorId,
  latestErrorCategory,
  onMode,
  onIndex,
  onSubmit,
  onError,
}: {
  session: ReviewSession
  current: ReviewItemAttempt
  original: AttemptItem
  latestErrorId: string | null
  latestErrorCategory: ErrorCategory | null
  onMode: (sessionId: string, mode: ReviewSession['mode']) => void
  onIndex: (sessionId: string, index: number) => void
  onSubmit: (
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
  onError: (
    entryId: string,
    patch: { category?: ErrorCategory; notes?: string },
  ) => void
}) {
  const navigate = useNavigate()
  const startedAt = useRef(0)
  const [selected, setSelected] = useState<number | null>(current.selectedIndex)
  const [confidence, setConfidence] = useState<ConfidenceLevel | null>(
    current.confidence,
  )
  const [reasoning, setReasoning] = useState(current.reasoning)
  const [eliminated, setEliminated] = useState<number[]>([])

  const submitted = Boolean(current.submittedAt)
  const showAnswers = submitted || session.mode === 'standard'
  const hidePrior = session.mode === 'blind' && !submitted
  const progress = ((session.currentIndex + 1) / session.items.length) * 100

  const submit = () => {
    if (selected === null || submitted) return
    if (startedAt.current === 0) startedAt.current = Date.now()
    onSubmit(session.id, current.id, {
      selectedIndex: selected,
      confidence,
      reasoning,
      timeMs: Date.now() - startedAt.current,
      errorCategory: null,
    })
  }

  return (
    <AppShell active="review">
      <div className="mx-auto max-w-3xl px-4 py-3 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/review')}
            className="text-sm font-semibold pe-accent-text"
          >
            ← Review hub
          </button>
          <span className="text-sm font-medium pe-muted">
            Question {session.currentIndex + 1} of {session.items.length}
          </span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--pe-card-bg)]">
          <div
            className="h-full rounded-full bg-[#5f7f6a]"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={session.mode === 'blind'}
            onClick={() => onMode(session.id, 'blind')}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              session.mode === 'blind'
                ? 'bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                : 'border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-heading'
            }`}
          >
            Blind review
          </button>
          <button
            type="button"
            aria-pressed={session.mode === 'standard'}
            onClick={() => onMode(session.id, 'standard')}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              session.mode === 'standard'
                ? 'bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                : 'border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-heading'
            }`}
          >
            Standard review
          </button>
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 py-6 pb-36 sm:px-8">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] pe-subtle">
          {original.sectionShort} · {original.topic}
        </p>
        <div className="mt-4 rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-8">
          {original.passage ? (
            <p className="mb-4 text-sm leading-relaxed pe-muted">
              {original.passage}
            </p>
          ) : null}
          <p className="text-[0.95rem] leading-relaxed pe-heading">
            {original.prompt}
          </p>
          <div
            className="mt-6 flex flex-col gap-3"
            role="radiogroup"
            aria-label="Answer choices"
          >
            {original.choices.map((label, i) => {
              const isOn = selected === i
              const isCorrect = i === original.correctIndex
              const wasOriginal = i === original.selectedIndex
              const crossed = eliminated.includes(i) && !showAnswers
              let row =
                'flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm '
              if (showAnswers && isCorrect) {
                row +=
                  'border-[#86efac] bg-[var(--pe-success-bg)] text-[var(--pe-success-fg)]'
              } else if (showAnswers && isOn && !isCorrect) {
                row += 'border-[#fca5a5] bg-[var(--pe-error-bg)] text-[var(--pe-error-fg)]'
              } else if (isOn) {
                row +=
                  'border-[#5f7f6a] bg-[var(--pe-card-bg-solid)] ring-1 ring-[#5f7f6a]/35'
              } else {
                row += 'border-[var(--pe-card-border)] bg-[var(--pe-card-bg)]'
              }
              return (
                <div key={i} className={row}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isOn}
                    disabled={submitted}
                    onClick={() => {
                      if (startedAt.current === 0)
                        startedAt.current = Date.now()
                      setSelected(i)
                    }}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left text-sm pe-heading"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold">
                      {LETTERS[i]}
                    </span>
                    <span className={crossed ? 'line-through opacity-60' : ''}>
                      {label}
                      {showAnswers && isCorrect ? (
                        <span className="ml-2 text-xs font-semibold">
                          (correct)
                        </span>
                      ) : null}
                      {showAnswers && !hidePrior && wasOriginal ? (
                        <span className="ml-2 text-xs font-semibold">
                          (original answer)
                        </span>
                      ) : null}
                      {submitted && isOn ? (
                        <span className="ml-2 text-xs font-semibold">
                          (review answer)
                        </span>
                      ) : null}
                    </span>
                  </button>
                  {!submitted ? (
                    <button
                      type="button"
                      className="text-[0.65rem] font-semibold pe-muted"
                      onClick={() =>
                        setEliminated((prev) =>
                          prev.includes(i)
                            ? prev.filter((n) => n !== i)
                            : [...prev, i],
                        )
                      }
                    >
                      {crossed ? 'Restore' : 'Cross out'}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>

          {!submitted ? (
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide pe-subtle">
                Confidence (optional)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={confidence === level}
                    onClick={() =>
                      setConfidence((prev) => (prev === level ? null : level))
                    }
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      confidence === level
                        ? 'bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                        : 'border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-heading'
                    }`}
                  >
                    {CONFIDENCE_LABELS[level]}
                  </button>
                ))}
              </div>
              <label className="mt-4 block text-xs font-semibold uppercase tracking-wide pe-subtle">
                Reasoning (optional)
                <textarea
                  value={reasoning}
                  onChange={(e) => setReasoning(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm font-normal normal-case tracking-normal pe-heading"
                  placeholder="Why does this choice fit the stem?"
                />
              </label>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <p className="text-sm pe-text">
                Review result:{' '}
                <strong>{current.isCorrect ? 'Correct' : 'Incorrect'}</strong>
                {current.understanding
                  ? ` · ${current.understanding.replaceAll('_', ' ')}`
                  : ''}
              </p>
              <p className="text-sm pe-muted">
                Original result stays{' '}
                {original.isCorrect ? 'correct' : 'incorrect'} and is not
                overwritten.
              </p>
              <div className="rounded-xl bg-[var(--pe-panel-bg)] px-4 py-3">
                <p className="text-[0.65rem] font-semibold uppercase tracking-wide pe-subtle">
                  Explanation
                </p>
                <p className="mt-1 text-sm leading-relaxed pe-text">
                  {original.explanation}
                </p>
              </div>
              <label className="block text-xs font-semibold pe-muted">
                Error category
                <select
                  className="mt-1 w-full rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
                  value={latestErrorCategory ?? current.errorCategory ?? ''}
                  onChange={(e) => {
                    const value = e.target.value as ErrorCategory
                    if (latestErrorId)
                      onError(latestErrorId, { category: value })
                  }}
                >
                  <option value="">None</option>
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {ERROR_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <ReviewTutorPanel
            item={original}
            selectedIndex={selected}
            confidence={confidence}
            reasoning={reasoning}
            revealed={submitted}
          />
        </div>
      </main>

      <footer className="fixed bottom-[4.75rem] left-0 right-0 z-20 border-t border-[var(--pe-card-border)] bg-[var(--pe-nav-bg)] px-4 py-4 backdrop-blur-2xl sm:bottom-0 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <button
            type="button"
            disabled={session.currentIndex === 0}
            onClick={() => onIndex(session.id, session.currentIndex - 1)}
            className="text-sm font-semibold pe-muted disabled:opacity-40"
          >
            Back
          </button>
          {!submitted ? (
            <button
              type="button"
              disabled={selected === null}
              onClick={submit}
              className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm"
            >
              Submit answer
            </button>
          ) : session.currentIndex >= session.items.length - 1 ? (
            <button
              type="button"
              onClick={() => navigate('/review')}
              className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm"
            >
              Finish session
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onIndex(session.id, session.currentIndex + 1)}
              className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm"
            >
              Next
            </button>
          )}
        </div>
      </footer>
    </AppShell>
  )
}
