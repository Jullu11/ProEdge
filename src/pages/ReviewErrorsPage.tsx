import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useReview } from '../context/useReview'
import { recommendConcepts } from '../lib/reviewAnalytics'
import { ERROR_CATEGORY_LABELS, type ErrorCategory } from '../types/review'

const CATEGORIES = Object.keys(ERROR_CATEGORY_LABELS) as ErrorCategory[]

export function ReviewErrorsPage() {
  const navigate = useNavigate()
  const { store, updateError } = useReview()
  const recs = useMemo(() => recommendConcepts(store), [store])
  const counts = useMemo(() => {
    const map = new Map<ErrorCategory, number>()
    for (const entry of store.errorLog) {
      map.set(entry.category, (map.get(entry.category) ?? 0) + 1)
    }
    return map
  }, [store.errorLog])

  return (
    <AppShell active="review">
      <main className="mx-auto max-w-3xl px-4 py-8 pb-28 sm:px-8">
        <button
          type="button"
          onClick={() => navigate('/review')}
          className="text-sm font-semibold pe-accent-text"
        >
          ← Review hub
        </button>
        <h1 className="onboarding-serif mt-3 text-3xl font-semibold pe-heading">
          Error log
        </h1>
        <p className="mt-2 text-sm pe-muted">
          Track why items broke down, then review the related concept rather
          than only the last missed question.
        </p>

        <section className="mt-6 rounded-2xl pe-card p-5 backdrop-blur-xl">
          <h2 className="text-sm font-semibold">Recurring categories</h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {CATEGORIES.map((cat) => (
              <li
                key={cat}
                className="flex justify-between rounded-xl bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
              >
                <span>{ERROR_CATEGORY_LABELS[cat]}</span>
                <span className="font-semibold">{counts.get(cat) ?? 0}</span>
              </li>
            ))}
          </ul>
        </section>

        {recs.length ? (
          <section className="mt-6 rounded-2xl pe-card p-5 backdrop-blur-xl">
            <h2 className="text-sm font-semibold">Concepts to revisit</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {recs.map((rec) => (
                <li key={rec.topic}>
                  <span className="font-semibold">{rec.topic}.</span>{' '}
                  {rec.reason}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="mt-6 space-y-3">
          {store.errorLog.length ? (
            [...store.errorLog].reverse().map((entry) => (
              <article
                key={entry.id}
                className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wide pe-subtle">
                  {entry.topic} · {new Date(entry.createdAt).toLocaleString()}
                </p>
                <label className="mt-2 block text-xs font-semibold pe-muted">
                  Category
                  <select
                    className="mt-1 w-full rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
                    value={entry.category}
                    onChange={(e) =>
                      updateError(entry.id, {
                        category: e.target.value as ErrorCategory,
                      })
                    }
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {ERROR_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </label>
                {entry.notes ? (
                  <p className="mt-2 text-sm pe-text">{entry.notes}</p>
                ) : null}
              </article>
            ))
          ) : (
            <p className="text-sm pe-muted">
              Submit a Smart Review item to start the log.
            </p>
          )}
        </section>
      </main>
    </AppShell>
  )
}
