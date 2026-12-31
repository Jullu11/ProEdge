import type { ImportedDiagnosticReport } from '../types/diagnosticImport'

function scoreColor(pct: number | null) {
  if (pct === null) return 'bg-[var(--pe-border)]'
  if (pct >= 70) return 'bg-[#5f7f6a]'
  if (pct >= 50) return 'bg-[#c4a882]'
  return 'bg-[#d97757]'
}

function BarStack({ pctCorrect }: { pctCorrect: number | null }) {
  if (pctCorrect === null) {
    return (
      <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--pe-panel-bg)] transition-colors duration-200 ease-out group-hover:bg-[var(--pe-hover-bg)] ">
        <div className="h-full w-full bg-[var(--pe-border)]" />
      </div>
    )
  }
  const p = Math.min(100, Math.max(0, pctCorrect))
  const wrong = 100 - p
  return (
    <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#fecaca] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[box-shadow] duration-200 ease-[cubic-bezier(0.25,0.1,0.25,1)] motion-safe:group-hover:shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_2px_8px_rgba(0,0,0,0.05)] ">
      <div className="h-full bg-[#5f7f6a]" style={{ width: `${p}%` }} />
      <div className="h-full bg-[#f87171]" style={{ width: `${wrong}%` }} />
    </div>
  )
}

export function DiagnosticImportedReportView({
  report,
}: {
  report: ImportedDiagnosticReport
}) {
  return (
    <div className="space-y-10">
      <header className="border-b border-[var(--pe-border)] pb-6">
        <p className="text-xs font-bold uppercase tracking-wide pe-subtle">
          AI-analyzed diagnostic
        </p>
        <h2 className="onboarding-serif mt-1 text-2xl font-semibold pe-heading sm:text-3xl">
          {report.reportTitle}
        </h2>
        <p className="mt-2 text-sm pe-muted">
          <span className="font-medium pe-text">{report.sourceFileName}</span>
          <span className="pe-subtle">
            {' '}
            ·{' '}
            {new Date(report.analyzedAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </span>
        </p>
      </header>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,220px)_1fr] lg:items-start">
        <div className="flex flex-col items-center rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] p-6 shadow-sm">
          <div
            className="relative flex h-36 w-36 items-center justify-center rounded-full border-[10px] border-[#5f7f6a]/35"
            style={{
              background:
                'conic-gradient(from 0deg, #5f7f6a 0% 42%, #e8dfd4 42% 100%)',
            }}
          >
            <div className="flex h-[5.5rem] w-[5.5rem] flex-col items-center justify-center rounded-full bg-[var(--pe-panel-bg)]">
              {report.totalScore != null ? (
                <>
                  <span className="onboarding-serif text-3xl font-bold tabular-nums pe-heading">
                    {report.totalScore}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wide pe-muted">
                    Total
                  </span>
                </>
              ) : (
                <span className="px-2 text-center text-xs font-medium pe-muted">
                  Total not detected in PDF
                </span>
              )}
            </div>
          </div>
          {report.totalPercentile ? (
            <p className="mt-4 text-center text-sm font-semibold pe-accent">
              {report.totalPercentile}
            </p>
          ) : null}
        </div>

        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
            Section scores
          </h3>
          <ul className="mt-4 space-y-4">
            {report.sections.length === 0 ? (
              <li className="text-sm pe-subtle">
                No section scores extracted — try a text-based PDF export.
              </li>
            ) : (
              report.sections.map((s) => {
                const pct =
                  s.scaledScore != null
                    ? Math.round(((s.scaledScore - 118) / (132 - 118)) * 100)
                    : null
                return (
                  <li
                    key={`${s.key}-${s.label}`}
                    className="group cursor-default rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-[transform,box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.25,0.1,0.25,1)] motion-safe:hover:-translate-y-px motion-safe:hover:border-[var(--pe-accent)] motion-safe:hover:bg-[var(--pe-hover-bg)] motion-safe:hover:shadow-[0_0_0_0.5px_rgba(60,42,30,0.07),0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(62,47,35,0.09)]   "
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold pe-heading">
                        {s.label}
                      </span>
                      <div className="flex items-baseline gap-2">
                        {s.scaledScore != null ? (
                          <span className="onboarding-serif text-xl font-semibold tabular-nums pe-heading">
                            {s.scaledScore}
                          </span>
                        ) : (
                          <span className="text-sm pe-subtle">—</span>
                        )}
                        {s.percentile ? (
                          <span className="text-xs pe-muted">
                            {s.percentile}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {s.correct != null && s.total != null ? (
                      <p className="mt-1 text-xs pe-muted">
                        {s.correct}/{s.total} correct
                      </p>
                    ) : null}
                    {pct !== null ? (
                      <div className="mt-2">
                        <div className="mb-1 flex justify-between text-[10px] pe-subtle">
                          <span>118</span>
                          <span>132 scale</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--pe-panel-bg)] transition-colors duration-200 ease-out group-hover:bg-[var(--pe-hover-bg)] ">
                          <div
                            className={`h-full rounded-full ${scoreColor(pct)}`}
                            style={{
                              width: `${Math.min(100, Math.max(4, pct))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : null}
                  </li>
                )
              })
            )}
          </ul>
        </div>
      </section>

      {report.subjectBreakdown.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
            By subject (from report)
          </h3>
          <ul className="mt-4 space-y-3">
            {report.subjectBreakdown.map((row) => (
              <li
                key={row.name}
                className="group cursor-default rounded-xl border border-transparent px-3 py-2.5 transition-[transform,box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.25,0.1,0.25,1)] motion-safe:hover:-translate-y-px motion-safe:hover:border-[var(--pe-border)] motion-safe:hover:bg-[var(--pe-hover-bg)]/85 motion-safe:hover:shadow-[0_0_0_0.5px_rgba(60,42,30,0.06),0_1px_2px_rgba(0,0,0,0.03),0_5px_18px_-5px_rgba(62,47,35,0.08)]   "
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium pe-text">
                    {row.name}
                    {row.questionCount != null ? ` (${row.questionCount})` : ''}
                  </span>
                  {row.percentCorrect != null ? (
                    <span className="tabular-nums pe-accent">
                      {row.percentCorrect.toFixed(1)}% correct
                    </span>
                  ) : (
                    <span className="pe-subtle">—</span>
                  )}
                </div>
                <div className="mt-1.5">
                  <BarStack pctCorrect={row.percentCorrect} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {report.passageHighlights.length > 0 ? (
        <section>
          <h3 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
            Passage & discrete highlights
          </h3>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {report.passageHighlights.map((p, i) => (
              <li
                key={`${p.section}-${p.label}-${i}`}
                className="rounded-lg border border-[var(--pe-border)] bg-[var(--pe-panel-bg)] px-3 py-2 text-sm"
              >
                <span className="text-xs font-semibold pe-accent">
                  {p.section}
                </span>
                <div className="mt-0.5 flex justify-between gap-2 pe-text">
                  <span>{p.label}</span>
                  <span className="tabular-nums font-semibold">
                    {p.correct}/{p.total}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-2xl pe-card p-5 sm:p-6">
        <h3 className="text-sm font-semibold uppercase tracking-wide pe-heading">
          Coach summary
        </h3>
        <div className="mt-3 whitespace-pre-wrap text-sm leading-relaxed pe-heading">
          {report.coachSummary}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--pe-chip-border)] bg-[var(--pe-chip-bg)] p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--pe-success-fg)]">
            Strengths
          </h3>
          <ul className="mt-3 list-inside list-disc space-y-2 text-sm text-[var(--pe-success-fg)]">
            {report.strengths.length ? (
              report.strengths.map((s) => <li key={s}>{s}</li>)
            ) : (
              <li className="list-none pe-muted">—</li>
            )}
          </ul>
        </section>
        <section className="rounded-2xl border border-[var(--pe-error-fg)]/30 bg-[var(--pe-error-bg)] p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-[var(--pe-error-fg)]">
            Growth areas
          </h3>
          <ul className="mt-3 list-inside list-disc space-y-2 text-sm text-[var(--pe-error-fg)]">
            {report.growthAreas.length ? (
              report.growthAreas.map((s) => <li key={s}>{s}</li>)
            ) : (
              <li className="list-none pe-muted">—</li>
            )}
          </ul>
        </section>
      </div>

      {report.studyPriorities.length > 0 ? (
        <section className="rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] p-5">
          <h3 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
            Suggested study priorities
          </h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed pe-text">
            {report.studyPriorities.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </section>
      ) : null}

      <details className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-panel-bg)] p-4 text-xs">
        <summary className="cursor-pointer font-semibold pe-muted">
          Extracted text preview (debug)
        </summary>
        <p className="mt-3 whitespace-pre-wrap break-words leading-relaxed pe-subtle">
          {report.textExcerpt}
        </p>
      </details>
    </div>
  )
}
