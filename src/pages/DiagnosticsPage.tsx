import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useProfile } from '../context/useProfile'
import { saveManualScore, uploadDiagnosticPdf } from '../lib/api'
import { takePendingDiagnosticPdf } from '../lib/pendingDiagnosticPdf'
import { extractMcatTotalFromPdfFile } from '../utils/mcatPdfScore'

export function DiagnosticsPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const flow = params.get('flow')
  const { profile, setProfile } = useProfile()
  const fileRef = useRef<HTMLInputElement>(null)

  const [pdfName, setPdfName] = useState(profile.diagnosticReportPdfName ?? '')
  const [loading, setLoading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [importedScore, setImportedScore] = useState<number | null>(null)

  useEffect(() => {
    if (flow === 'take') {
      navigate('/diagnostics/test', { replace: true })
    }
  }, [flow, navigate])

  const processPdfFile = async (file: File) => {
    const isPdf =
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      setError('Please choose a PDF file.')
      return
    }

    setLoading(true)
    setError(null)
    setImportedScore(null)
    setPdfName(file.name)
    setProfile({ diagnosticReportPdfName: file.name })

    try {
      let score: number | null = null
      try {
        const serverScores = await uploadDiagnosticPdf(file)
        score = serverScores.totalScore
      } catch {
        const result = await extractMcatTotalFromPdfFile(file)
        score = result.score
        if (score != null) {
          await saveManualScore(score).catch(() => undefined)
        }
      }

      if (score != null) {
        const n = Math.min(528, Math.max(472, Math.round(score)))
        setImportedScore(n)
        setProfile({
          baselineScore: n,
          baselineUnknown: false,
          diagnosticReportPdfName: file.name,
        })
      } else {
        setError(
          "We couldn't find a total score (472-528) in that PDF. Try another export, or continue and enter the score later.",
        )
      }
    } catch {
      setError(
        'Could not read that PDF. It may be encrypted or image-only; try a text-based export from AAMC.',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (flow !== 'import') return
    const pending = takePendingDiagnosticPdf()
    if (pending) {
      void processPdfFile(pending)
    }
    // Process a file chosen during onboarding once when this page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow])

  if (flow === 'take') {
    return null
  }

  const onFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void processPdfFile(file)
    e.target.value = ''
  }

  const onDropPdf = (e: DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void processPdfFile(file)
  }

  if (flow === 'import') {
    return (
      <AppShell active="diagnostic">
        <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-lg flex-col justify-center px-6 py-16 pb-28">
          <div className="rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-8">
            <h1 className="onboarding-serif text-2xl font-semibold tracking-tight pe-heading sm:text-3xl">
              Import score report
            </h1>
            <p className="mt-3 text-sm leading-relaxed pe-muted">
              Upload an AAMC or practice-test PDF and we&apos;ll pull your total
              score when it is present.
            </p>

            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={onFileInput}
            />

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDropPdf}
              className={`mt-6 flex w-full flex-col items-center rounded-2xl border border-dashed px-4 py-8 text-center transition ${
                dragOver
                  ? 'border-[#5f7f6a] bg-[var(--pe-success-bg)]'
                  : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'
              }`}
            >
              <span className="text-sm font-semibold pe-heading">
                {pdfName || 'Drop a report PDF here or click to browse'}
              </span>
              <span className="mt-1 text-xs pe-subtle">
                Text-based exports work best.
              </span>
            </button>

            {loading ? (
              <p className="mt-4 text-sm pe-muted">Reading your report…</p>
            ) : null}
            {error ? (
              <p className="mt-4 rounded-xl bg-[var(--pe-error-bg)] px-4 py-3 text-sm text-[var(--pe-error-fg)]">
                {error}
              </p>
            ) : null}
            {importedScore != null ? (
              <p className="mt-4 rounded-xl bg-[var(--pe-success-bg)] px-4 py-3 text-sm text-[var(--pe-success-fg)]">
                Imported total score:{' '}
                <span className="font-semibold">{importedScore}</span>
              </p>
            ) : null}

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="pe-btn pe-btn-primary w-full rounded-full px-5 py-2.5 text-sm"
              >
                Go to dashboard
              </button>
              <button
                type="button"
                onClick={() => navigate('/study-plan')}
                className="pe-btn pe-btn-secondary w-full rounded-full px-5 py-2.5 text-sm"
              >
                View study plan
              </button>
            </div>
          </div>
        </div>
      </AppShell>
    )
  }

  const blurb =
    "Take a full-length diagnostic here, or import your score and report if you've already completed one elsewhere."

  return (
    <AppShell active="diagnostic">
      <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-lg flex-col justify-center px-6 py-16 pb-28">
        <div className="rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-8">
          <h1 className="onboarding-serif text-2xl font-semibold tracking-tight pe-heading sm:text-3xl">
            Diagnostics
          </h1>
          <p className="mt-3 text-sm leading-relaxed pe-muted">{blurb}</p>
          <div className="mt-8 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => navigate('/diagnostics/test')}
              className="pe-btn pe-btn-primary w-full rounded-full px-5 py-2.5 text-sm"
            >
              Take diagnostic
            </button>
            <button
              type="button"
              onClick={() => navigate('/diagnostics?flow=import')}
              className="pe-btn pe-btn-secondary w-full rounded-full px-5 py-2.5 text-sm"
            >
              Import PDF report
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="inline-flex w-fit text-sm font-semibold pe-accent-text underline-offset-4 hover:underline"
            >
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
