import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import { useNavigate } from 'react-router-dom'
import { AnalyticsScoreChart } from '../components/AnalyticsScoreChart'
import { AppShell } from '../components/AppShell'
import { PdfReportPreview } from '../components/PdfReportPreview'
import { generatePlan, isBackendApiEnabled } from '../lib/api'
import {
  confirmAnalyticsReport,
  deleteAnalyticsReport,
  fetchAnalyticsDashboard,
  generateAnalyticsInsights,
  previewAnalyticsReport,
  updateAnalyticsReport,
  type AnalyticsDashboard,
  type AnalyticsPreview,
  type AnalyticsReport,
} from '../lib/analyticsApi'
import {
  examDisplayName,
  filterScoreTrend,
  targetStatus,
  type ScoreSourceFilter,
} from '../lib/analyticsScoreHistory'
import { hashReportText } from '../lib/pdfTextClean'
import {
  validateScores,
  type ExtractedScores,
  type ScoreField,
} from '../lib/scorePipeline'
import { extractPdfTextWithOcrFallback } from '../utils/mcatPdfScore'

type AnalyticsTab = 'overview' | 'reports' | 'compare'
type ChartSeries =
  | 'totalScore'
  | 'chemPhysScore'
  | 'carsScore'
  | 'bioBiochemScore'
  | 'psychSocScore'

const CHART_OPTIONS: Array<{
  value: ChartSeries
  label: string
  min: number
  max: number
}> = [
  { value: 'totalScore', label: 'Total score', min: 472, max: 528 },
  { value: 'chemPhysScore', label: 'Chemistry & Physics', min: 118, max: 132 },
  { value: 'carsScore', label: 'CARS', min: 118, max: 132 },
  {
    value: 'bioBiochemScore',
    label: 'Biology & Biochemistry',
    min: 118,
    max: 132,
  },
  {
    value: 'psychSocScore',
    label: 'Psychology & Sociology',
    min: 118,
    max: 132,
  },
]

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

function formatDate(value: string | null | undefined) {
  if (!value) return 'Undated'
  const parsed = new Date(`${value}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function shortMonth(value: string | null | undefined) {
  if (!value) return '—'
  const parsed = new Date(`${value}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, { month: 'short' })
}

function reportLabel(report: AnalyticsReport) {
  return `${formatDate(report.testDate)} · ${scoreValue(report.totalScore)}`
}

function draftFromReport(report: AnalyticsReport): ExtractedScores {
  return {
    totalScore: report.totalScore,
    carsScore: report.carsScore,
    bioBiochemScore: report.bioBiochemScore,
    chemPhysScore: report.chemPhysScore,
    psychSocScore: report.psychSocScore,
    percentile: report.percentile,
    testDate: report.testDate,
  }
}

function sectionBarWidth(score: number | null) {
  if (score == null) return 0
  return Math.max(0, Math.min(100, ((score - 118) / 14) * 100))
}

export function AiAnalyticsPage() {
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)

  const [tab, setTab] = useState<AnalyticsTab>('overview')
  const [dragOver, setDragOver] = useState(false)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dashboard, setDashboard] = useState<AnalyticsDashboard | null>(null)
  const [reports, setReports] = useState<AnalyticsReport[]>([])
  const [insightsError, setInsightsError] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [chartSeries, setChartSeries] = useState<ChartSeries>('totalScore')
  const [sourceFilter, setSourceFilter] = useState<ScoreSourceFilter>('all')
  const [chartFrom, setChartFrom] = useState('')
  const [chartTo, setChartTo] = useState('')
  const [compareLeft, setCompareLeft] = useState('')
  const [compareRight, setCompareRight] = useState('')

  const [pdfFile, setPdfFile] = useState<File | null>(null)
  const [cleanedText, setCleanedText] = useState('')
  const [sourceFileName, setSourceFileName] = useState('')
  const [extractionMethod, setExtractionMethod] = useState<'pdfjs' | 'ocr'>(
    'pdfjs',
  )
  const [fileHash, setFileHash] = useState('')
  const [preview, setPreview] = useState<AnalyticsPreview | null>(null)
  const [editingReport, setEditingReport] = useState<AnalyticsReport | null>(
    null,
  )
  const [draft, setDraft] = useState<ExtractedScores>(emptyDraft())
  const [allowDuplicate, setAllowDuplicate] = useState(false)

  const confirming = Boolean(preview || editingReport)

  const loadDashboard = async () => {
    if (!isBackendApiEnabled()) {
      setError('Start the API to load real AI Analytics.')
      return
    }
    const data = await fetchAnalyticsDashboard()
    setDashboard(data)
    setReports(data.reports ?? [])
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
          err instanceof Error
            ? err.message
            : 'Gemini insights failed. Metrics below are still real.',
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

  useEffect(() => {
    if (!reports.length) {
      setCompareLeft('')
      setCompareRight('')
      return
    }
    const ids = new Set(reports.map((report) => report.reportId))
    const newestId = reports[0].reportId
    const oldestId = reports[reports.length - 1]?.reportId ?? newestId
    setCompareLeft((current) => (ids.has(current) ? current : oldestId))
    setCompareRight((current) => (ids.has(current) ? current : newestId))
  }, [reports])

  useEffect(() => {
    if (reports.length < 2 || !compareLeft || compareLeft !== compareRight)
      return
    const newestId = reports[0].reportId
    const oldestId = reports[reports.length - 1]?.reportId ?? newestId
    if (oldestId === newestId) return
    setCompareLeft(oldestId)
    setCompareRight(newestId)
  }, [reports, compareLeft, compareRight])

  const resetConfirm = () => {
    setPreview(null)
    setEditingReport(null)
    setPdfFile(null)
    setDraft(emptyDraft())
    setAllowDuplicate(false)
    setCleanedText('')
    setSourceFileName('')
    setFileHash('')
  }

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
    setEditingReport(null)
    setPdfFile(file)
    setSourceFileName(file.name)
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
      setExtractionMethod(extracted.method)
      setFileHash(hash)
      setPreview(nextPreview)
      setDraft(nextPreview.draft)
      setAllowDuplicate(false)
    } catch (err) {
      setPdfFile(null)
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
      if (editingReport) {
        const updated = await updateAnalyticsReport(
          editingReport.reportId,
          validation.scores,
          allowDuplicate,
        )
        setReports(updated.reports)
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                metrics: updated.metrics,
                reports: updated.reports,
                practicePath: updated.practicePath,
              }
            : prev,
        )
      } else {
        await confirmAnalyticsReport({
          cleanedText,
          sourceFileName,
          extractionMethod,
          fileHash,
          scores: validation.scores,
          allowDuplicate,
        })
      }
      resetConfirm()
      await loadDashboard()
      setTab('overview')
    } catch (err) {
      const duplicate =
        err instanceof Error &&
        'duplicate' in err &&
        Boolean((err as { duplicate?: boolean }).duplicate)
      if (duplicate) {
        setAllowDuplicate(true)
        setError(
          'This looks like a duplicate report. Review the scores and confirm again if you still want to save it.',
        )
      } else {
        setError(
          err instanceof Error ? err.message : 'Could not save this report.',
        )
      }
    } finally {
      setLoading(false)
    }
  }

  const openSavedReport = (report: AnalyticsReport) => {
    setPreview(null)
    setPdfFile(null)
    setEditingReport(report)
    setSourceFileName(report.sourceFileName ?? 'Saved report')
    setDraft(draftFromReport(report))
    setAllowDuplicate(false)
    setError(null)
  }

  const removeReport = async (report: AnalyticsReport) => {
    const label = report.sourceFileName ?? 'this report'
    if (
      !window.confirm(
        `Delete ${label}? This removes it from your analytics history.`,
      )
    ) {
      return
    }
    setLoading(true)
    setError(null)
    try {
      const result = await deleteAnalyticsReport(report.reportId)
      setReports(result.reports)
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              metrics: result.metrics,
              reports: result.reports,
              practicePath: result.practicePath,
            }
          : prev,
      )
      await loadDashboard()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not delete this report.',
      )
    } finally {
      setLoading(false)
    }
  }

  const liveValidation = confirming ? validateScores(draft) : null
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
  const chartOption =
    CHART_OPTIONS.find((item) => item.value === chartSeries) ?? CHART_OPTIONS[0]
  const visibleTrend = useMemo(
    () =>
      filterScoreTrend(
        metrics?.scoreTrend ?? [],
        sourceFilter,
        chartFrom || null,
        chartTo || null,
      ),
    [chartFrom, chartTo, metrics?.scoreTrend, sourceFilter],
  )
  const chartPoints = useMemo(() => {
    return visibleTrend
      .map((point, index) => {
        const value = point[chartSeries]
        if (value == null) return null
        const previous = visibleTrend
          .slice(0, index)
          .reverse()
          .find((item) => item[chartSeries] != null)
        const previousValue = previous?.[chartSeries] ?? null
        return {
          id: point.reportId ?? point.scoreId ?? `trend-${index}`,
          label: shortMonth(point.testDate),
          dateLabel: formatDate(point.testDate),
          name: examDisplayName(point),
          value,
          change: previousValue == null ? null : value - previousValue,
          reportId: point.reportId ?? null,
        }
      })
      .filter((point): point is NonNullable<typeof point> => point != null)
  }, [chartSeries, visibleTrend])

  const latestDate =
    [...(metrics?.scoreTrend ?? [])]
      .reverse()
      .find((point) => point.totalScore != null)?.testDate ??
    reports[0]?.testDate ??
    null
  const targetCard = targetStatus(
    metrics?.currentScore ?? null,
    metrics?.targetScore ?? null,
  )

  const leftReport =
    reports.find((report) => report.reportId === compareLeft) ?? null
  const rightReport =
    reports.find((report) => report.reportId === compareRight) ?? null

  const runStudyPlan = async () => {
    setActionBusy('plan')
    try {
      await generatePlan()
      navigate('/study-plan')
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not generate a study plan.',
      )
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
        err instanceof Error
          ? err.message
          : 'Gemini insights failed. Metrics below are still real.',
      )
    } finally {
      setActionBusy(null)
    }
  }

  return (
    <AppShell active="analytics" className="pb-40 sm:pb-36">
      <div
        className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8"
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="onboarding-serif text-3xl font-semibold tracking-tight pe-heading sm:text-4xl">
              AI analytics
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed pe-muted sm:text-base">
              See what changed and where to focus next.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => fileRef.current?.click()}
            className="pe-btn pe-btn-primary rounded-full px-5 py-2.5 text-sm"
          >
            {loading ? (progress ?? 'Working…') : '+ Upload report'}
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          aria-hidden
          onChange={onInput}
        />

        {error ? (
          <p className="mt-4 text-sm text-[var(--pe-error-fg)]" role="alert">
            {error}
          </p>
        ) : null}

        {confirming ? (
          <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(18rem,0.9fr)]">
            <PdfReportPreview
              file={pdfFile}
              fileName={sourceFileName}
              excerpt={editingReport?.excerpt ?? preview?.excerpt}
              onReplace={pdfFile ? () => fileRef.current?.click() : undefined}
              onRemove={pdfFile ? resetConfirm : undefined}
            />
            <form
              onSubmit={confirmDraft}
              className="rounded-2xl pe-card p-5 backdrop-blur-xl"
            >
              <h2 className="onboarding-serif text-2xl pe-heading">
                Confirm scores
              </h2>
              <p className="mt-2 text-sm pe-muted">
                Check each value against the report. Missing values stay blank.
              </p>
              <p className="mt-1 text-xs pe-subtle">
                {sourceFileName}
                {preview
                  ? ` · ${extractionMethod === 'ocr' ? 'OCR fallback' : 'PDF.js text'}`
                  : ' · saved report'}
              </p>
              <div className="mt-4 grid gap-3">
                {(
                  [
                    ['totalScore', 'Total (472–528)'],
                    ['chemPhysScore', 'Chemistry & Physics (118–132)'],
                    ['carsScore', 'CARS (118–132)'],
                    ['bioBiochemScore', 'Biology & Biochemistry (118–132)'],
                    ['psychSocScore', 'Psychology & Sociology (118–132)'],
                    ['percentile', 'Percentile'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="text-xs font-semibold pe-muted">
                    {label}
                    <input
                      className="mt-1 w-full rounded-lg border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
                      inputMode="numeric"
                      value={draft[key] ?? ''}
                      aria-invalid={Boolean(fieldError(key))}
                      onChange={(ev) =>
                        setDraft((prev) => ({
                          ...prev,
                          [key]: parseField(ev.target.value),
                        }))
                      }
                    />
                    {fieldError(key) ? (
                      <span className="mt-1 block text-xs font-medium text-[var(--pe-error-fg)]">
                        {fieldError(key)}
                      </span>
                    ) : null}
                  </label>
                ))}
                <label className="text-xs font-semibold pe-muted">
                  Exam date
                  <input
                    type="date"
                    className="mt-1 w-full rounded-lg border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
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
                <ul className="mt-4 space-y-1 text-xs text-[var(--pe-warning-fg)]">
                  {formWarnings.map((w) => (
                    <li key={`${w.field ?? 'form'}-${w.code}-${w.message}`}>
                      {w.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              {formErrors.length ? (
                <ul className="mt-2 space-y-1 text-xs text-[var(--pe-error-fg)]">
                  {formErrors.map((w) => (
                    <li key={`${w.field ?? 'form'}-${w.code}-${w.message}`}>
                      {w.message}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="mt-5 flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={confirmDisabled}
                  className="pe-btn pe-btn-primary rounded-full px-5 py-2.5 text-sm"
                >
                  {allowDuplicate
                    ? 'Save duplicate anyway'
                    : 'Confirm and save'}
                </button>
                <button
                  type="button"
                  onClick={resetConfirm}
                  className="pe-btn pe-btn-secondary rounded-full px-5 py-2.5 text-sm"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            <div className="mt-8 flex flex-wrap gap-2">
              {(
                [
                  ['overview', 'Overview'],
                  ['reports', 'My reports'],
                  ['compare', 'Compare exams'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`rounded-full px-4 py-2 text-sm font-semibold ${
                    tab === key
                      ? 'bg-[var(--pe-card-bg-solid)] pe-heading shadow-sm'
                      : 'pe-text hover:bg-[var(--pe-hover-bg)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === 'overview' ? (
              <div className="mt-6 space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <article className="rounded-2xl pe-card p-5">
                    <p className="text-sm pe-muted">Current score</p>
                    <p className="onboarding-serif mt-2 text-4xl pe-heading">
                      {scoreValue(metrics?.currentScore)}
                    </p>
                    <p className="mt-1 text-xs pe-subtle">
                      {formatDate(latestDate)}
                    </p>
                  </article>
                  <article className="rounded-2xl pe-card p-5">
                    <p className="text-sm pe-muted">Target</p>
                    <p className="onboarding-serif mt-2 text-4xl pe-heading">
                      {scoreValue(metrics?.targetScore)}
                    </p>
                    <p className="mt-1 text-xs pe-subtle">MCAT score goal</p>
                  </article>
                  <article className="rounded-2xl pe-card p-5">
                    <p className="text-sm pe-muted">{targetCard.label}</p>
                    <p className="onboarding-serif mt-2 text-4xl pe-accent">
                      {scoreValue(targetCard.value)}
                    </p>
                    <p className="mt-1 text-xs pe-subtle">{targetCard.hint}</p>
                  </article>
                  <article className="rounded-2xl pe-card p-5">
                    <p className="text-sm pe-muted">Score change</p>
                    <p className="onboarding-serif mt-2 text-4xl pe-accent">
                      {metrics?.scoreImprovement == null
                        ? '—'
                        : `${metrics.scoreImprovement > 0 ? '+' : ''}${metrics.scoreImprovement}`}
                    </p>
                    <p className="mt-1 text-xs pe-subtle">Since first exam</p>
                  </article>
                </div>

                <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(18rem,0.7fr)]">
                  <section className="rounded-2xl pe-card p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="onboarding-serif text-2xl pe-heading">
                        Score history
                      </h2>
                      <div className="flex flex-wrap gap-2">
                        <select
                          aria-label="Chart score"
                          className="rounded-full border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-1.5 text-sm"
                          value={chartSeries}
                          onChange={(e) =>
                            setChartSeries(e.target.value as ChartSeries)
                          }
                        >
                          {CHART_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Score source"
                          className="rounded-full border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-1.5 text-sm"
                          value={sourceFilter}
                          onChange={(e) =>
                            setSourceFilter(e.target.value as ScoreSourceFilter)
                          }
                        >
                          <option value="all">All comparable exams</option>
                          <option value="analytics_pdf">
                            Uploaded PDF reports
                          </option>
                          <option value="manual">Manual scores</option>
                          <option value="pdf_import">Diagnostics</option>
                        </select>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <label className="text-xs font-semibold pe-muted">
                        From
                        <input
                          type="date"
                          aria-label="Chart start date"
                          className="ml-2 rounded-full border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-1.5 text-sm"
                          value={chartFrom}
                          onChange={(e) => setChartFrom(e.target.value)}
                        />
                      </label>
                      <label className="text-xs font-semibold pe-muted">
                        To
                        <input
                          type="date"
                          aria-label="Chart end date"
                          className="ml-2 rounded-full border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-1.5 text-sm"
                          value={chartTo}
                          onChange={(e) => setChartTo(e.target.value)}
                        />
                      </label>
                    </div>
                    <AnalyticsScoreChart
                      points={chartPoints}
                      min={chartOption.min}
                      max={chartOption.max}
                      target={
                        chartSeries === 'totalScore'
                          ? metrics?.targetScore
                          : null
                      }
                      emptyLabel={
                        (metrics?.scoreTrend?.length ?? 0) > 0
                          ? 'No scores match this source or date range.'
                          : 'Score history appears after at least one confirmed score.'
                      }
                      onPointClick={(point) => {
                        const report = reports.find(
                          (item) => item.reportId === point.reportId,
                        )
                        if (report) openSavedReport(report)
                      }}
                    />
                    {chartPoints.length ? (
                      <p className="mt-2 text-sm pe-muted">
                        {chartPoints[chartPoints.length - 1].dateLabel} ·{' '}
                        {chartPoints[chartPoints.length - 1].value} ·{' '}
                        {chartPoints[chartPoints.length - 1].name}
                      </p>
                    ) : null}
                  </section>

                  <section className="rounded-2xl bg-[#2f5d4e] p-6 text-white">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/80">
                      AI coach
                    </p>
                    <h2 className="onboarding-serif mt-3 text-3xl">
                      {dashboard?.insights?.[0]?.title ??
                        'Insights from your real scores'}
                    </h2>
                    <p className="mt-3 text-sm leading-relaxed text-white/90">
                      {dashboard?.insights?.[0]?.body ??
                        'Confirm a score report to generate coaching from your calculated metrics.'}
                    </p>
                    {dashboard?.insights?.[1] ? (
                      <p className="mt-3 text-sm leading-relaxed text-white/90">
                        {dashboard.insights[1].body}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setTab('compare')}
                      className="pe-btn pe-btn-secondary mt-6 rounded-full px-5 py-2.5 text-sm"
                    >
                      Compare exams →
                    </button>
                  </section>
                </div>

                <section className="rounded-2xl pe-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="onboarding-serif text-2xl pe-heading">
                      Latest section scores
                    </h2>
                    {reports[0] ? (
                      <button
                        type="button"
                        onClick={() => openSavedReport(reports[0])}
                        className="pe-btn pe-btn-secondary rounded-full px-4 py-1.5 text-sm"
                      >
                        View report
                      </button>
                    ) : null}
                  </div>
                  {metrics?.sections.some(
                    (s) => s.latestScore != null || s.practiceAttempts > 0,
                  ) ? (
                    <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                      {metrics.sections.map((row) => (
                        <li key={row.key}>
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-semibold pe-heading">
                              {row.label}
                            </span>
                            <span className="onboarding-serif text-lg pe-accent">
                              {scoreValue(row.latestScore)}
                            </span>
                          </div>
                          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--pe-border)]">
                            <div
                              className="h-full rounded-full bg-[#5f7f6a]"
                              style={{
                                width: `${sectionBarWidth(row.latestScore)}%`,
                              }}
                            />
                          </div>
                          <p className="mt-1 text-xs pe-muted">
                            {row.practiceAttempts
                              ? `Practice accuracy ${row.practiceAccuracy ?? '—'}% across ${row.practiceAttempts} items`
                              : 'No ProEdge practice items for this section yet.'}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm pe-muted">
                      Section scores appear after a confirmed report with
                      section values, or after practice items are stored.
                    </p>
                  )}
                </section>

                {!reports.length ? (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => fileRef.current?.click()}
                    className={`flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-6 py-12 transition ${
                      dragOver
                        ? 'border-[#5f7f6a] bg-[var(--pe-card-bg)]'
                        : 'border-[var(--pe-card-border)] bg-[var(--pe-card-bg)] hover:border-white/70'
                    }`}
                  >
                    <PdfIcon className="pe-accent" />
                    <span className="mt-4 text-sm font-semibold pe-heading">
                      Drop a report PDF here or click to browse
                    </span>
                    <span className="mt-2 text-center text-xs pe-muted">
                      The uploaded PDF stays visible while you confirm scores.
                    </span>
                  </button>
                ) : null}

                <section>
                  <h2 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
                    Topic breakdown
                  </h2>
                  {metrics?.topics.length ? (
                    <ul className="mt-4 space-y-2">
                      {metrics.topics.slice(0, 12).map((topic) => (
                        <li
                          key={topic.topic}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--pe-card-border)] bg-[var(--pe-card-bg)] px-3 py-2 text-sm"
                        >
                          <span>
                            {topic.topic}{' '}
                            <span className="text-xs uppercase pe-subtle">
                              {topic.priority}
                            </span>
                          </span>
                          <span>
                            {topic.accuracy != null
                              ? `${topic.accuracy}%`
                              : '—'}{' '}
                            · {topic.correct}/{topic.attempts}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm pe-muted">
                      Topic accuracy comes from ProEdge diagnostic, CARS,
                      mini-exam, and review items.
                    </p>
                  )}
                </section>

                <section>
                  <h2 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
                    Mistake analysis
                  </h2>
                  {metrics?.repeatedMistakes.length ? (
                    <ul className="mt-4 space-y-2">
                      {metrics.repeatedMistakes.map((m) => (
                        <li
                          key={`${m.category}-${m.topic}`}
                          className="rounded-lg border border-[var(--pe-card-border)] bg-[var(--pe-card-bg)] px-3 py-2 text-sm"
                        >
                          {m.category}
                          {m.topic ? ` · ${m.topic}` : ''} · {m.count} times
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm pe-muted">
                      Repeated mistakes appear after Smart Review logs the same
                      error category more than once.
                    </p>
                  )}
                  {metrics ? (
                    <p className="mt-3 text-xs pe-muted">
                      Practice accuracy:{' '}
                      {metrics.accuracy.percent != null
                        ? `${metrics.accuracy.percent}% (${metrics.accuracy.correct}/${metrics.accuracy.total})`
                        : 'no practice items yet'}
                      {' · '}
                      Review retention:{' '}
                      {metrics.reviewRetention.percent != null
                        ? `${metrics.reviewRetention.percent}%`
                        : 'not enough reviewed misses yet'}
                      {metrics.studyConsistency.percent != null
                        ? ` · Task consistency ${metrics.studyConsistency.percent}%`
                        : ''}
                    </p>
                  ) : null}
                </section>

                <section>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
                      More insights
                    </h2>
                    <button
                      type="button"
                      onClick={() => void updateInsights()}
                      disabled={actionBusy === 'insights'}
                      className="pe-btn pe-btn-secondary rounded-full px-4 py-1.5 text-xs"
                    >
                      {actionBusy === 'insights'
                        ? 'Updating…'
                        : 'Update insights'}
                    </button>
                  </div>
                  {insightsError ? (
                    <p className="mt-3 text-sm text-[var(--pe-warning-fg)]" role="status">
                      {insightsError} Calculated metrics above are still shown.
                    </p>
                  ) : null}
                  {dashboard?.insights && dashboard.insights.length > 2 ? (
                    <ul className="mt-4 space-y-4">
                      {dashboard.insights.slice(2).map((insight) => (
                        <li
                          key={insight.title}
                          className="rounded-xl pe-card p-4"
                        >
                          <p className="font-semibold pe-heading">
                            {insight.title}
                          </p>
                          <p className="mt-1 text-sm leading-relaxed pe-text">
                            {insight.body}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>

                <section>
                  <h2 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
                    Recommended actions
                  </h2>
                  {dashboard?.actions?.length ? (
                    <ul className="mt-4 space-y-3">
                      {dashboard.actions.map((action) => (
                        <li
                          key={action.title}
                          className="rounded-xl pe-card p-4"
                        >
                          <p className="font-semibold pe-heading">
                            {action.title}
                          </p>
                          <p className="mt-1 text-sm pe-text">
                            {action.detail}
                          </p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm pe-muted">
                      Recommended actions are generated from your current
                      metrics.
                    </p>
                  )}
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => void runStudyPlan()}
                      disabled={actionBusy === 'plan'}
                      className="pe-btn pe-btn-primary rounded-full px-5 py-2.5 text-sm"
                    >
                      {actionBusy === 'plan'
                        ? 'Generating…'
                        : 'Generate updated study plan'}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(weakestPath)}
                      className="pe-btn pe-btn-secondary rounded-full px-5 py-2.5 text-sm"
                    >
                      Practice weak topics
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/review')}
                      className="pe-btn pe-btn-secondary rounded-full px-5 py-2.5 text-sm"
                    >
                      Review previous mistakes
                    </button>
                  </div>
                </section>

                {metrics?.missing.length ? (
                  <section>
                    <h2 className="text-sm font-semibold uppercase tracking-wide pe-subtle">
                      Missing data
                    </h2>
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm pe-muted">
                      {metrics.missing.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            ) : null}

            {tab === 'reports' ? (
              <section className="mt-6 rounded-2xl pe-card p-5">
                <h2 className="onboarding-serif text-2xl pe-heading">
                  My reports
                </h2>
                <p className="mt-2 text-sm pe-muted">
                  Choose a report to check or edit its scores.
                </p>
                {reports.length ? (
                  <ul className="mt-4 divide-y divide-[var(--pe-border)]">
                    {reports.map((report) => (
                      <li
                        key={report.reportId}
                        className="flex flex-wrap items-center justify-between gap-3 py-4"
                      >
                        <div>
                          <p className="font-semibold pe-accent">
                            {report.sourceFileName ?? 'Confirmed report'}
                          </p>
                          <p className="text-sm pe-muted">
                            {formatDate(report.testDate)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="onboarding-serif text-xl pe-heading">
                            {scoreValue(report.totalScore)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openSavedReport(report)}
                            className="pe-btn pe-btn-secondary rounded-full px-3 py-1.5 text-sm"
                          >
                            View & edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeReport(report)}
                            className="pe-btn pe-btn-destructive rounded-full px-3 py-1.5 text-sm"
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm pe-muted">
                    Confirmed score reports will appear here after you upload
                    and save them.
                  </p>
                )}
              </section>
            ) : null}

            {tab === 'compare' ? (
              <section className="mt-6 rounded-2xl pe-card p-5">
                <h2 className="onboarding-serif text-2xl pe-heading">
                  Compare exams
                </h2>
                {reports.length >= 2 ? (
                  <>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <select
                        aria-label="First exam"
                        className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
                        value={compareLeft}
                        onChange={(e) => setCompareLeft(e.target.value)}
                      >
                        {reports.map((report) => (
                          <option key={report.reportId} value={report.reportId}>
                            {reportLabel(report)}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Second exam"
                        className="rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
                        value={compareRight}
                        onChange={(e) => setCompareRight(e.target.value)}
                      >
                        {reports.map((report) => (
                          <option
                            key={`right-${report.reportId}`}
                            value={report.reportId}
                          >
                            {reportLabel(report)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {leftReport && rightReport ? (
                      <ul className="mt-5 divide-y divide-[var(--pe-border)]">
                        {(
                          [
                            ['Total score', 'totalScore'],
                            ['Chemistry & Physics', 'chemPhysScore'],
                            ['CARS', 'carsScore'],
                            ['Biology & Biochemistry', 'bioBiochemScore'],
                            ['Psychology & Sociology', 'psychSocScore'],
                          ] as const
                        ).map(([label, key]) => {
                          const from = leftReport[key]
                          const to = rightReport[key]
                          const delta =
                            from != null && to != null ? to - from : null
                          return (
                            <li
                              key={key}
                              className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                            >
                              <span className="pe-text">{label}</span>
                              <span className="font-semibold pe-heading">
                                {scoreValue(from)} → {scoreValue(to)}{' '}
                                <span className="pe-accent">
                                  {delta == null
                                    ? ''
                                    : delta > 0
                                      ? `+${delta}`
                                      : String(delta)}
                                </span>
                              </span>
                            </li>
                          )
                        })}
                      </ul>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-3 text-sm pe-muted">
                    Compare exams appears after at least two confirmed score
                    reports.
                  </p>
                )}
              </section>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  )
}
