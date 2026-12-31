import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { generatePlan, isBackendApiEnabled } from '../lib/api'
import {
  confirmAnalyticsReport,
  fetchAnalyticsDashboard,
  generateAnalyticsInsights,
  previewAnalyticsReport,
  type AnalyticsDashboard,
  type AnalyticsPreview,
} from '../lib/analyticsApi'
import { hashReportText } from '../lib/pdfTextClean'
import {
  validateScores,
  type ExtractedScores,
  type ScoreField,
} from '../lib/scorePipeline'
import { extractPdfTextWithOcrFallback } from '../utils/mcatPdfScore'

function PdfIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M12 18V12" />
      <path d="m9 15 3-3 3 3" />
    </svg>
  )
}

function scoreValue(n: number | null | undefined) {
  return n == null ? '—' : String(n)
}

function emptyDraft(): ExtractedScores {
  return {
    totalScore: null,
    carsScore: null,
    bioBiochemScore: null,
    chemPhysScore: null,
    psychSocScore: null,
    percentile: null,
    testDate: null,
  }
}

function parseField(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const n = Number.parseInt(trimmed, 10)
  return Number.isFinite(n) ? n : null
}

export function AiAnalyticsPage() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)

  const [dragOver, setDragOver] = useState(false)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dashboard, setDashboard] = useState<AnalyticsDashboard | null>(null)
  const [insightsError, setInsightsError] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<string | null>(null)

  const [cleanedText, setCleanedText] = useState('')
  const [sourceFileName, setSourceFileName] = useState('')
  const [extractionMethod, setExtractionMethod] = useState<'pdfjs' | 'ocr'>('pdfjs')
  const [fileHash, setFileHash] = useState('')
  const [preview, setPreview] = useState<AnalyticsPreview | null>(null)
  const [draft, setDraft] = useState<ExtractedScores>(emptyDraft())
  const [allowDuplicate, setAllowDuplicate] = useState(false)

  const loadDashboard = async () => {
    if (!isBackendApiEnabled()) {
      setError('Start the API to load real AI Analytics.')
      return
    }
    const data = await fetchAnalyticsDashboard()
    setDashboard(data)
    if (data.insightsStale || !data.insights) {
      try {
        const generated = await generateAnalyticsInsights()
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                metrics: generated.metrics,
                insights: generated.insights.insights,
                actions: generated.insights.actions,
                insightsGeneratedAt: generated.insights.generatedAt,
                insightsStale: generated.insights.stale,
                practicePath: generated.practicePath,
              }
            : prev,
        )
        setInsightsError(generated.insights.error)
      } catch (err) {
        setInsightsError(
          err instanceof Error ? err.message : 'Gemini insights failed. Metrics below are still real.',
        )
      }
    } else {
      setInsightsError(null)
    }
  }

  useEffect(() => {
    loadDashboard().catch((err) => {
      setError(err instanceof Error ? err.message : 'Could not load analytics.')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const processFile = async (file: File) => {
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setError('Please upload a PDF.')
      return
    }
    setLoading(true)
    setError(null)
    setPreview(null)
    try {
      const extracted = await extractPdfTextWithOcrFallback(file, (p) => {
        setProgress(p.message)
      })
      const hash = await hashReportText(extracted.text)
      const nextPreview = await previewAnalyticsReport({
        cleanedText: extracted.text,
        sourceFileName: file.name,
        extractionMethod: extracted.method,
        fileHash: hash,
      })
      setCleanedText(extracted.text)
      setSourceFileName(file.name)
      setExtractionMethod(extracted.method)
      setFileHash(hash)
      setPreview(nextPreview)
      setDraft(nextPreview.draft)
      setAllowDuplicate(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that PDF.')
    } finally {
      setLoading(false)
      setProgress(null)
    }
  }

  const onInput = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) await processFile(f)
    e.target.value = ''
  }

  const onDrop = async (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) await processFile(f)
  }

  const confirmDraft = async (e: FormEvent) => {
    e.preventDefault()
    const validation = validateScores(draft)
    if (validation.errors.length) {
      setError(validation.errors[0].message)
      return
    }
    setLoading(true)
    setError(null)
    try {
      await confirmAnalyticsReport({
        cleanedText,
        sourceFileName,
        extractionMethod,
        fileHash,
        scores: validation.scores,
        allowDuplicate,
      })
      setPreview(null)
      await loadDashboard()
    } catch (err) {
      const duplicate =
        err instanceof Error && 'duplicate' in err && Boolean((err as { duplicate?: boolean }).duplicate)
      if (duplicate) {
        setAllowDuplicate(true)
        setError(
          'This looks like a duplicate report. Review the scores and confirm again if you still want to save it.',
        )
      } else {
        setError(err instanceof Error ? err.message : 'Could not save this report.')
      }
    } finally {
      setLoading(false)
    }
  }

  const liveValidation = preview ? validateScores(draft) : null
  const fieldError = (field: ScoreField) =>
    liveValidation?.errors.find((item) => item.field === field)?.message ?? null
  const formErrors = (liveValidation?.errors ?? []).filter(
    (item) => !item.field || item.field === 'form',
  )
  const formWarnings = [
    ...(liveValidation?.warnings ?? []),
    ...(preview?.warnings ?? []),
  ].filter(
    (item, index, list) =>
      list.findIndex(
        (other) =>
          other.code === item.code &&
          other.message === item.message &&
          (other.field ?? 'form') === (item.field ?? 'form'),
      ) === index,
  )
  const confirmDisabled = loading || Boolean(liveValidation?.errors.length)

  const metrics = dashboard?.metrics
  const weakestPath = dashboard?.practicePath ?? '/diagnostics/test'

  const runStudyPlan = async () => {
    setActionBusy('plan')
    try {
      await generatePlan()
      navigate('/study-plan')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate a study plan.')
    } finally {
      setActionBusy(null)
    }
  }

  const updateInsights = async () => {
    setActionBusy('insights')
    try {
      const generated = await generateAnalyticsInsights()
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              metrics: generated.metrics,
              insights: generated.insights.insights,
              actions: generated.insights.actions,
              insightsGeneratedAt: generated.insights.generatedAt,
              insightsStale: generated.insights.stale,
              practicePath: generated.practicePath,
            }
          : prev,
      )
      setInsightsError(generated.insights.error)
    } catch (err) {
      setInsightsError(
        err instanceof Error ? err.message : 'Gemini insights failed. Metrics below are still real.',
      )
    } finally {
      setActionBusy(null)
    }
  }

  return (
    <AppShell active="analytics" className="pb-28 sm:pb-24">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight text-[#2c2825] sm:text-4xl">
          AI analytics
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#7a6e66] sm:text-base">
          Upload a practice or score-report PDF. ProEdge extracts text, uses OCR only
          when needed, asks you to confirm scores, then calculates metrics from your
          real history. Insights explain those metrics and do not invent performance.
        </p>

        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          aria-hidden
          onChange={onInput}
        />

        <button
          type="button"
          disabled={loading}
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={`mt-8 flex w-full max-w-xl flex-col items-center rounded-2xl border-2 border-dashed px-6 py-12 transition backdrop-blur-xl ${
            dragOver
              ? 'border-[#5f7f6a] bg-white/50'
              : 'border-white/50 bg-white/25 hover:border-white/70'
          } disabled:cursor-not-allowed disabled:opacity-50`}
        >
          <PdfIcon className="text-[#5f7f6a]" />
          <span className="mt-4 text-sm font-semibold text-[#2c2825]">
            {loading ? progress ?? 'Working…' : 'Drop a report PDF here or click to browse'}
          </span>
          <span className="mt-2 text-center text-xs text-[#7a6e66]">
            Text PDFs use PDF.js. Scanned pages fall back to OCR. You confirm scores before they are saved.
          </span>
        </button>

        {error ? (
          <p className="mt-4 max-w-xl text-sm text-[#b91c1c]" role="alert">
            {error}
          </p>
        ) : null}

        {preview ? (
          <form
            onSubmit={confirmDraft}
            className="mt-10 max-w-2xl rounded-2xl border border-white/40 bg-white/25 p-5 backdrop-blur-xl"
          >
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Confirm extracted scores
            </h2>
            <p className="mt-2 text-sm text-[#3d3835]">
              {sourceFileName} · {extractionMethod === 'ocr' ? 'OCR fallback' : 'PDF.js text'}
            </p>
            <p className="mt-1 text-xs text-[#7a6e66]">
              Missing values stay blank. Edit anything that looks wrong before saving.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {(
                [
                  ['totalScore', 'Total (472–528)'],
                  ['chemPhysScore', 'Chem/Phys (118–132)'],
                  ['carsScore', 'CARS (118–132)'],
                  ['bioBiochemScore', 'Bio/Biochem (118–132)'],
                  ['psychSocScore', 'Psych/Soc (118–132)'],
                  ['percentile', 'Percentile'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="text-xs font-semibold text-[#5c534c]">
                  {label}
                  <input
                    className="mt-1 w-full rounded-lg border border-[#e8dfd4] bg-white/80 px-3 py-2 text-sm"
                    inputMode="numeric"
                    value={draft[key] ?? ''}
                    aria-invalid={Boolean(fieldError(key))}
                    onChange={(ev) =>
                      setDraft((prev) => ({ ...prev, [key]: parseField(ev.target.value) }))
                    }
                  />
                  {fieldError(key) ? (
                    <span className="mt-1 block text-xs font-medium text-[#b91c1c]">
                      {fieldError(key)}
                    </span>
                  ) : null}
                </label>
              ))}
              <label className="text-xs font-semibold text-[#5c534c] sm:col-span-2">
                Test date
                <input
                  type="date"
                  className="mt-1 w-full rounded-lg border border-[#e8dfd4] bg-white/80 px-3 py-2 text-sm"
                  value={draft.testDate ?? ''}
                  onChange={(ev) =>
                    setDraft((prev) => ({
                      ...prev,
                      testDate: ev.target.value || null,
                    }))
                  }
                />
              </label>
            </div>
            {formWarnings.length ? (
              <ul className="mt-4 space-y-1 text-xs text-[#9a3412]">
                {formWarnings.map((w) => (
                  <li key={`${w.field ?? 'form'}-${w.code}-${w.message}`}>{w.message}</li>
                ))}
              </ul>
            ) : null}
            {formErrors.length ? (
              <ul className="mt-2 space-y-1 text-xs text-[#b91c1c]">
                {formErrors.map((w) => (
                  <li key={`${w.field ?? 'form'}-${w.code}-${w.message}`}>{w.message}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={confirmDisabled}
                className="rounded-full bg-[#5f7f6a] px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {allowDuplicate ? 'Save duplicate anyway' : 'Confirm and save'}
              </button>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-full border border-[#e8dfd4] px-5 py-2.5 text-sm font-semibold text-[#5c534c]"
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}

        <div className="mt-12 space-y-10">
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Performance overview
            </h2>
            {metrics?.currentScore != null || metrics?.targetScore != null ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-white/40 bg-white/25 p-4">
                  <p className="text-xs text-[#9a8b7e]">Current score</p>
                  <p className="onboarding-serif mt-1 text-2xl">{scoreValue(metrics?.currentScore)}</p>
                </div>
                <div className="rounded-xl border border-white/40 bg-white/25 p-4">
                  <p className="text-xs text-[#9a8b7e]">Target</p>
                  <p className="onboarding-serif mt-1 text-2xl">{scoreValue(metrics?.targetScore)}</p>
                </div>
                <div className="rounded-xl border border-white/40 bg-white/25 p-4">
                  <p className="text-xs text-[#9a8b7e]">Remaining gap</p>
                  <p className="onboarding-serif mt-1 text-2xl">{scoreValue(metrics?.targetGap)}</p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                No confirmed score or target yet. Upload a report or set a target on Profile.
              </p>
            )}
            {metrics ? (
              <p className="mt-3 text-xs text-[#7a6e66]">
                Practice accuracy:{' '}
                {metrics.accuracy.percent != null
                  ? `${metrics.accuracy.percent}% (${metrics.accuracy.correct}/${metrics.accuracy.total})`
                  : 'no practice items yet'}
                {metrics.scoreImprovement != null
                  ? ` · Score change ${metrics.scoreImprovement > 0 ? '+' : ''}${metrics.scoreImprovement}`
                  : ''}
                {metrics.studyConsistency.percent != null
                  ? ` · Task consistency ${metrics.studyConsistency.percent}%`
                  : ''}
              </p>
            ) : null}
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Score trends
            </h2>
            {metrics && metrics.scoreTrend.filter((p) => p.totalScore != null).length >= 2 ? (
              <ol className="mt-4 space-y-2">
                {metrics.scoreTrend
                  .filter((p) => p.totalScore != null)
                  .map((point, i) => (
                    <li
                      key={`${point.testDate}-${point.totalScore}-${i}`}
                      className="flex justify-between rounded-lg border border-white/30 bg-white/20 px-3 py-2 text-sm"
                    >
                      <span>{point.testDate ?? 'Undated'}</span>
                      <span className="font-semibold">{point.totalScore}</span>
                    </li>
                  ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Score trends appear after at least two confirmed scores in your history.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Section analysis
            </h2>
            {metrics?.sections.some((s) => s.latestScore != null || s.practiceAttempts > 0) ? (
              <ul className="mt-4 space-y-3">
                {metrics.sections.map((row) => (
                  <li
                    key={row.key}
                    className="rounded-xl border border-white/40 bg-white/25 px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#2c2825]">{row.label}</span>
                      <span className="onboarding-serif text-lg tabular-nums text-[#5f7f6a]">
                        {scoreValue(row.latestScore)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#7a6e66]">
                      {row.practiceAttempts
                        ? `Practice accuracy ${row.practiceAccuracy ?? '—'}% across ${row.practiceAttempts} items`
                        : 'No ProEdge practice items for this section yet.'}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Section scores appear after a confirmed report with section values, or after practice items are stored.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Topic breakdown
            </h2>
            {metrics?.topics.length ? (
              <ul className="mt-4 space-y-2">
                {metrics.topics.slice(0, 12).map((topic) => (
                  <li
                    key={topic.topic}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/30 bg-white/20 px-3 py-2 text-sm"
                  >
                    <span>
                      {topic.topic}{' '}
                      <span className="text-xs uppercase text-[#9a8b7e]">{topic.priority}</span>
                    </span>
                    <span>
                      {topic.accuracy != null ? `${topic.accuracy}%` : '—'} · {topic.correct}/
                      {topic.attempts}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Topic accuracy comes from ProEdge diagnostic, CARS, mini-exam, and review items. PDF reports without question-level data do not invent topics.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Mistake analysis
            </h2>
            {metrics?.repeatedMistakes.length ? (
              <ul className="mt-4 space-y-2">
                {metrics.repeatedMistakes.map((m) => (
                  <li
                    key={`${m.category}-${m.topic}`}
                    className="rounded-lg border border-white/30 bg-white/20 px-3 py-2 text-sm"
                  >
                    {m.category}
                    {m.topic ? ` · ${m.topic}` : ''} · {m.count} times
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Repeated mistakes appear after Smart Review logs the same error category more than once.
              </p>
            )}
            {metrics ? (
              <p className="mt-3 text-xs text-[#7a6e66]">
                Review retention:{' '}
                {metrics.reviewRetention.percent != null
                  ? `${metrics.reviewRetention.percent}%`
                  : 'not enough reviewed misses yet'}
                {' · '}
                Confidence accuracy:{' '}
                {metrics.confidenceAccuracy.percent != null
                  ? `${metrics.confidenceAccuracy.percent}%`
                  : 'no confident answers yet'}
                {metrics.averageResponseTimeMs != null
                  ? ` · Avg response ${Math.round(metrics.averageResponseTimeMs / 100) / 10}s`
                  : ''}
              </p>
            ) : null}
          </section>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
                AI insights
              </h2>
              <button
                type="button"
                onClick={() => void updateInsights()}
                disabled={actionBusy === 'insights'}
                className="rounded-full border border-[#e8dfd4] px-4 py-1.5 text-xs font-semibold text-[#5c534c]"
              >
                {actionBusy === 'insights' ? 'Updating…' : 'Update insights'}
              </button>
            </div>
            {insightsError ? (
              <p className="mt-3 text-sm text-[#9a3412]" role="status">
                {insightsError} Calculated metrics above are still shown.
              </p>
            ) : null}
            {dashboard?.insights?.length ? (
              <ul className="mt-4 space-y-4">
                {dashboard.insights.map((insight) => (
                  <li key={insight.title} className="rounded-xl border border-white/40 bg-white/25 p-4">
                    <p className="font-semibold text-[#2c2825]">{insight.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-[#3d3835]">{insight.body}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Insights appear after metrics are calculated. If Gemini is unavailable, this section stays empty and the metrics remain.
              </p>
            )}
          </section>

          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
              Recommended actions
            </h2>
            {dashboard?.actions?.length ? (
              <ul className="mt-4 space-y-3">
                {dashboard.actions.map((action) => (
                  <li key={action.title} className="rounded-xl border border-white/40 bg-white/25 p-4">
                    <p className="font-semibold text-[#2c2825]">{action.title}</p>
                    <p className="mt-1 text-sm text-[#3d3835]">{action.detail}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-[#7a6e66]">
                Recommended actions are generated from your current metrics. You can still use the buttons below.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void runStudyPlan()}
                disabled={actionBusy === 'plan'}
                className="rounded-full bg-[#5f7f6a] px-5 py-2.5 text-sm font-semibold text-white"
              >
                {actionBusy === 'plan' ? 'Generating…' : 'Generate updated study plan'}
              </button>
              <button
                type="button"
                onClick={() => navigate(weakestPath)}
                className="rounded-full border border-[#5f7f6a] px-5 py-2.5 text-sm font-semibold text-[#5f7f6a]"
              >
                Practice weak topics
              </button>
              <button
                type="button"
                onClick={() => navigate('/review')}
                className="rounded-full border border-[#e8dfd4] px-5 py-2.5 text-sm font-semibold text-[#5c534c]"
              >
                Review previous mistakes
              </button>
            </div>
          </section>

          {metrics?.missing.length ? (
            <section>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-[#9a8b7e]">
                Missing data
              </h2>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[#7a6e66]">
                {metrics.missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </AppShell>
  )
}
