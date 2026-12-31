import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useProfile } from '../context/useProfile'

const LETTERS = ['A', 'B', 'C', 'D'] as const

export function DiagnosticResultsPage() {
  const navigate = useNavigate()
  const { profile } = useProfile()
  const summary = profile.diagnosticSummary
  const rows = summary?.questionResults

  return (
    <AppShell active="diagnostic">
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mb-4 text-sm font-semibold pe-accent-text hover:text-[var(--pe-heading)]"
        >
          ← Back
        </button>
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight pe-heading sm:text-4xl">
          Mini diagnostic — results
        </h1>
        {rows?.length ? (
          <button
            type="button"
            onClick={() => navigate('/review')}
            className="pe-btn pe-btn-primary mt-4 rounded-full px-5 py-2.5 text-sm shadow-sm"
          >
            Open Smart Review
          </button>
        ) : null}
        {summary ? (
          <p className="mt-2 text-sm pe-muted">
            {new Date(summary.completedAt).toLocaleDateString(undefined, {
              dateStyle: 'long',
            })}
            {' · '}
            {summary.overallCorrect} / {summary.overallTotal} correct
          </p>
        ) : null}

        {!summary ? (
          <p className="mt-8 text-sm pe-muted">
            No diagnostic on file.{' '}
            <button
              type="button"
              onClick={() => navigate('/diagnostics/test')}
              className="font-semibold pe-accent-text underline-offset-4 hover:underline"
            >
              Take the mini diagnostic
            </button>
          </p>
        ) : !rows?.length ? (
          <div className="mt-8 rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] p-6">
            <p className="text-sm leading-relaxed pe-text">
              Per-question breakdowns are available for attempts completed after
              this update. Retake once to see each question, your answer, the
              correct answer, and a short explanation.
            </p>
            <button
              type="button"
              onClick={() => navigate('/diagnostics/test')}
              className="pe-btn pe-btn-primary mt-4 rounded-full px-5 py-2.5 text-sm shadow-sm"
            >
              Retake mini diagnostic
            </button>
          </div>
        ) : (
          <ul className="mt-8 space-y-6">
            {rows.map((r) => (
              <li
                key={r.index}
                className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] p-5 shadow-[0_8px_28px_-16px_rgba(90,70,55,0.12)] sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] pe-subtle">
                    Q{r.index} · {r.sectionShort}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      r.isCorrect
                        ? 'bg-[var(--pe-success-bg)] text-[var(--pe-success-fg)]'
                        : 'bg-[var(--pe-error-bg)] text-[var(--pe-error-fg)]'
                    }`}
                  >
                    {r.isCorrect ? 'Correct' : 'Incorrect'}
                  </span>
                </div>
                <p className="mt-3 text-[0.95rem] leading-relaxed pe-heading">
                  {r.prompt}
                </p>
                <ul className="mt-4 space-y-2">
                  {r.choices.map((label, i) => {
                    const isCorrectChoice = i === r.correctIndex
                    const isSelected = i === r.selectedIndex
                    let rowClass =
                      'rounded-xl border px-3 py-2.5 text-sm leading-snug '
                    if (isCorrectChoice) {
                      rowClass +=
                        'border-[var(--pe-success-fg)]/40 bg-[var(--pe-success-bg)] text-[var(--pe-success-fg)]'
                    } else if (isSelected && !r.isCorrect) {
                      rowClass +=
                        'border-[var(--pe-error-fg)]/40 bg-[var(--pe-error-bg)] text-[var(--pe-error-fg)]'
                    } else {
                      rowClass +=
                        'border-[var(--pe-border)] bg-[var(--pe-panel-bg)] pe-muted'
                    }
                    return (
                      <li key={i} className={rowClass}>
                        <span className="font-semibold tabular-nums">
                          {LETTERS[i]}.{' '}
                        </span>
                        {label}
                        {isCorrectChoice ? (
                          <span className="ml-2 text-xs font-semibold text-[var(--pe-success-fg)]">
                            (correct)
                          </span>
                        ) : null}
                        {isSelected && !isCorrectChoice ? (
                          <span className="ml-2 text-xs font-semibold text-[var(--pe-error-fg)]">
                            (your answer)
                          </span>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
                <div className="mt-4 rounded-xl bg-[var(--pe-panel-bg)] px-4 py-3">
                  <p className="text-[0.65rem] font-semibold uppercase tracking-wide pe-subtle">
                    Explanation
                  </p>
                  <p className="mt-1 text-sm leading-relaxed pe-text">
                    {r.explanation}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </AppShell>
  )
}
