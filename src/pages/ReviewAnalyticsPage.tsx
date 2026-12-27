import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useReview } from '../context/useReview'
import { buildReviewAnalytics } from '../lib/reviewAnalytics'
import { ERROR_CATEGORY_LABELS, type ErrorCategory } from '../types/review'

function fmtMs(ms: number | null): string {
  if (ms == null) return '—'
  return `${Math.round(ms / 1000)}s`
}

export function ReviewAnalyticsPage() {
  const navigate = useNavigate()
  const { store } = useReview()
  const analytics = useMemo(() => buildReviewAnalytics(store), [store])

  return (
    <AppShell active="review">
      <main className="mx-auto max-w-4xl px-4 py-8 pb-28 sm:px-8">
        <button
          type="button"
          onClick={() => navigate('/review')}
          className="text-sm font-semibold text-[#5f7f6a]"
        >
          ← Review hub
        </button>
        <h1 className="onboarding-serif mt-3 text-3xl font-semibold text-[#1a1816]">
          Review analytics
        </h1>
        <p className="mt-2 text-sm text-[#5c534c]">
          Topic mastery requires at least three independent confident correct
          reviews across more than one session. A single original correct answer
          is not mastery.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Original accuracy"
            value={
              analytics.originalAccuracy == null
                ? '—'
                : `${analytics.originalAccuracy}%`
            }
            detail={`${analytics.originalCorrect}/${analytics.originalTotal}`}
          />
          <Metric
            label="Review accuracy"
            value={
              analytics.reviewAccuracy == null
                ? '—'
                : `${analytics.reviewAccuracy}%`
            }
            detail={`${analytics.reviewCorrect}/${analytics.reviewTotal}`}
          />
          <Metric
            label="Retention"
            value={analytics.retention == null ? '—' : `${analytics.retention}%`}
            detail="Originally missed, later correct"
          />
          <Metric
            label="Due cards"
            value={String(analytics.dueCount)}
            detail="Spaced repetition"
          />
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <Metric
            label="Confident reviews"
            value={
              analytics.confidentShare == null
                ? '—'
                : `${analytics.confidentShare}%`
            }
            detail="Share of reviews marked confident"
          />
          <Metric
            label="Guessed reviews"
            value={
              analytics.guessedShare == null ? '—' : `${analytics.guessedShare}%`
            }
            detail="Share of reviews marked guessed"
          />
          <Metric
            label="Avg original time"
            value={fmtMs(analytics.avgOriginalTimeMs)}
            detail="Per item, when captured"
          />
          <Metric
            label="Avg review time"
            value={fmtMs(analytics.avgReviewTimeMs)}
            detail="Per independent redo"
          />
        </div>

        <section className="mt-8 rounded-2xl border border-white/40 bg-white/25 p-5 backdrop-blur-xl">
          <h2 className="text-sm font-semibold text-[#2c2825]">
            Recurring mistakes
          </h2>
          {analytics.recurringMistakes.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {analytics.recurringMistakes.map((row) => (
                <li key={row.category} className="flex justify-between gap-3">
                  <span>
                    {ERROR_CATEGORY_LABELS[row.category as ErrorCategory] ??
                      row.category}
                  </span>
                  <span className="font-semibold">{row.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-[#7a6e66]">
              No error-log entries yet.
            </p>
          )}
        </section>

        <section className="mt-6 rounded-2xl border border-white/40 bg-white/25 p-5 backdrop-blur-xl">
          <h2 className="text-sm font-semibold text-[#2c2825]">Topic mastery</h2>
          {analytics.topicMastery.length ? (
            <ul className="mt-3 space-y-3">
              {analytics.topicMastery.map((row) => (
                <li
                  key={row.topic}
                  className="rounded-xl border border-[#e8dfd4] bg-white/80 p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#2c2825]">
                      {row.topic}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                        row.mastered
                          ? 'bg-[#dcfce7] text-[#166534]'
                          : 'bg-[#f5f0eb] text-[#7a6e66]'
                      }`}
                    >
                      {row.mastered ? 'Mastered' : 'In progress'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#7a6e66]">
                    Original {row.originalCorrect}/{row.originalTotal} ·
                    independent confident corrects{' '}
                    {row.independentConfidentCorrect} · sessions {row.sessionCount}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-[#7a6e66]">
              Complete a quiz to see topic mastery.
            </p>
          )}
        </section>
      </main>
    </AppShell>
  )
}

function Metric({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail: string
}) {
  return (
    <div className="rounded-2xl border border-white/40 bg-white/25 p-4 backdrop-blur-xl">
      <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-[#9a8b7e]">
        {label}
      </p>
      <p className="onboarding-serif mt-1 text-2xl font-semibold text-[#1a1816]">
        {value}
      </p>
      <p className="mt-1 text-xs text-[#7a6e66]">{detail}</p>
    </div>
  )
}
