import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useReview } from '../context/useReview'
import { availableTopics, filterReviewQueue } from '../lib/reviewFilters'
import { recommendConcepts } from '../lib/reviewAnalytics'
import {
  DEFAULT_REVIEW_FILTERS,
  type ReviewFilters,
  type ReviewMode,
} from '../types/review'
import {
  DIAGNOSTIC_SECTION_SHORT,
  type DiagnosticSectionKey,
} from '../types/profile'

const SECTIONS: Array<DiagnosticSectionKey | 'any'> = [
  'any',
  'chemPhys',
  'cars',
  'bioBiochem',
  'psychSoc',
]

export function ReviewHubPage() {
  const navigate = useNavigate()
  const { store, startSession } = useReview()
  const [filters, setFilters] = useState<ReviewFilters>(DEFAULT_REVIEW_FILTERS)
  const [mode, setMode] = useState<ReviewMode>('blind')

  const queue = useMemo(
    () => filterReviewQueue(store, filters),
    [store, filters],
  )
  const topics = useMemo(() => availableTopics(store), [store])
  const recs = useMemo(() => recommendConcepts(store), [store])
  const dueCount = store.srsCards.filter(
    (c) => c.dueAt <= new Date().toISOString(),
  ).length

  const patch = (partial: Partial<ReviewFilters>) =>
    setFilters((prev) => ({ ...prev, ...partial }))

  const begin = (dueOnly: boolean) => {
    const items = dueOnly
      ? filterReviewQueue(store, { ...filters, dueOnly: true })
      : queue
    if (!items.length) return
    const session = startSession(
      items.map((item) => item.id),
      mode,
    )
    navigate(`/review/session/${session.id}`)
  }

  return (
    <AppShell active="review">
      <main className="mx-auto max-w-4xl px-4 py-8 pb-28 sm:px-8">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[#9a8b7e]">
          Independent redo
        </p>
        <h1 className="onboarding-serif mt-2 text-3xl font-semibold text-[#1a1816]">
          Smart Review
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5c534c]">
          Redo previously completed ProEdge questions without seeing your old
          answers. Original exam scores stay unchanged.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <Stat label="Ready to review" value={String(queue.length)} />
          <Stat label="Due now" value={String(dueCount)} />
          <Stat
            label="Saved attempts"
            value={String(store.attempts.length)}
          />
        </div>

        {!store.attempts.length ? (
          <div className="mt-8 rounded-2xl border border-white/40 bg-white/25 p-6 backdrop-blur-xl">
            <p className="text-sm text-[#3d3835]">
              Finish a mini diagnostic, CARS practice set, or mini exam first.
              Smart Review uses those completed questions.
            </p>
            <button
              type="button"
              onClick={() => navigate('/diagnostics/test')}
              className="mt-4 rounded-full bg-[#5f7f6a] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Take the mini diagnostic
            </button>
          </div>
        ) : (
          <>
            <section className="mt-8 rounded-2xl border border-white/40 bg-white/25 p-5 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl sm:p-6">
              <h2 className="text-sm font-semibold text-[#2c2825]">Filters</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-[#7a6e66]">
                  Original result
                  <select
                    className="mt-1 w-full rounded-xl border border-[#e8dfd4] bg-white/90 px-3 py-2 text-sm text-[#2c2825]"
                    value={filters.originalCorrectness}
                    onChange={(e) =>
                      patch({
                        originalCorrectness: e.target
                          .value as ReviewFilters['originalCorrectness'],
                      })
                    }
                  >
                    <option value="any">Any</option>
                    <option value="correct">Originally correct</option>
                    <option value="incorrect">Originally incorrect</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#7a6e66]">
                  Section
                  <select
                    className="mt-1 w-full rounded-xl border border-[#e8dfd4] bg-white/90 px-3 py-2 text-sm text-[#2c2825]"
                    value={filters.sectionKey}
                    onChange={(e) =>
                      patch({
                        sectionKey: e.target
                          .value as ReviewFilters['sectionKey'],
                      })
                    }
                  >
                    {SECTIONS.map((key) => (
                      <option key={key} value={key}>
                        {key === 'any'
                          ? 'Any section'
                          : DIAGNOSTIC_SECTION_SHORT[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#7a6e66]">
                  Topic
                  <select
                    className="mt-1 w-full rounded-xl border border-[#e8dfd4] bg-white/90 px-3 py-2 text-sm text-[#2c2825]"
                    value={filters.topic}
                    onChange={(e) => patch({ topic: e.target.value })}
                  >
                    <option value="any">Any topic</option>
                    {topics.map((topic) => (
                      <option key={topic} value={topic}>
                        {topic}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-[#7a6e66]">
                  Previous review
                  <select
                    className="mt-1 w-full rounded-xl border border-[#e8dfd4] bg-white/90 px-3 py-2 text-sm text-[#2c2825]"
                    value={filters.reviewPerformance}
                    onChange={(e) =>
                      patch({
                        reviewPerformance: e.target
                          .value as ReviewFilters['reviewPerformance'],
                      })
                    }
                  >
                    <option value="any">Any</option>
                    <option value="never">Never reviewed</option>
                    <option value="missed">Missed on review</option>
                    <option value="correct">Correct on review</option>
                  </select>
                </label>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Toggle
                  on={filters.flaggedOnly}
                  label="Flagged"
                  onClick={() => patch({ flaggedOnly: !filters.flaggedOnly })}
                />
                <Toggle
                  on={filters.lowConfidenceOnly}
                  label="Guessed / unsure"
                  onClick={() =>
                    patch({ lowConfidenceOnly: !filters.lowConfidenceOnly })
                  }
                />
                <Toggle
                  on={filters.slowOnly}
                  label="Slow answers"
                  onClick={() => patch({ slowOnly: !filters.slowOnly })}
                />
                <Toggle
                  on={filters.dueOnly}
                  label="Due for spaced review"
                  onClick={() => patch({ dueOnly: !filters.dueOnly })}
                />
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#9a8b7e]">
                  Mode
                </span>
                <Toggle
                  on={mode === 'blind'}
                  label="Blind review"
                  onClick={() => setMode('blind')}
                />
                <Toggle
                  on={mode === 'standard'}
                  label="Standard review"
                  onClick={() => setMode('standard')}
                />
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={!queue.length}
                  onClick={() => begin(false)}
                  className="rounded-full bg-[#5f7f6a] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-45"
                >
                  Start filtered session ({queue.length})
                </button>
                <button
                  type="button"
                  disabled={!dueCount}
                  onClick={() => begin(true)}
                  className="rounded-full border border-[#e8dfd4] bg-white/90 px-5 py-2.5 text-sm font-semibold text-[#4a423c] disabled:opacity-45"
                >
                  Review due cards
                </button>
              </div>
            </section>

            {recs.length ? (
              <section className="mt-6 rounded-2xl border border-white/40 bg-white/25 p-5 backdrop-blur-xl">
                <h2 className="text-sm font-semibold text-[#2c2825]">
                  Recommended concepts
                </h2>
                <ul className="mt-3 space-y-2 text-sm text-[#3d3835]">
                  {recs.map((rec) => (
                    <li key={rec.topic}>
                      <span className="font-semibold">{rec.topic}.</span>{' '}
                      {rec.reason}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate('/review/analytics')}
                className="text-sm font-semibold text-[#5f7f6a] hover:underline"
              >
                Review analytics
              </button>
              <button
                type="button"
                onClick={() => navigate('/review/errors')}
                className="text-sm font-semibold text-[#5f7f6a] hover:underline"
              >
                Error log
              </button>
            </div>
          </>
        )}
      </main>
    </AppShell>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/40 bg-white/25 p-4 backdrop-blur-xl">
      <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-[#9a8b7e]">
        {label}
      </p>
      <p className="onboarding-serif mt-1 text-2xl font-semibold text-[#1a1816]">
        {value}
      </p>
    </div>
  )
}

function Toggle({
  on,
  label,
  onClick,
}: {
  on: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-semibold ${
        on
          ? 'bg-[#5f7f6a] text-white'
          : 'border border-[#e8dfd4] bg-white/80 text-[#5c534c]'
      }`}
    >
      {label}
    </button>
  )
}
