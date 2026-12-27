import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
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
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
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
        setProfile({ baselineScore: n, diagnosticReportPdfName: file.name })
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
          <div className="rounded-2xl border border-white/40 bg-white/25 p-6 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl sm:p-8">
            <h1 className="onboarding-serif text-2xl font-semibold tracking-tight text-[#2c2825] sm:text-3xl">
              Import score report
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#7a6e66]">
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
                  ? 'border-[#5f7f6a] bg-[#f0f6f2]'
                  : 'border-[#d4c9be] bg-white/70'
              }`}
            >
              <span className="text-sm font-semibold text-[#2c2825]">
                {pdfName || 'Drop a report PDF here or click to browse'}
              </span>
              <span className="mt-1 text-xs text-[#9a8b7e]">
                Text-based exports work best.
              </span>
            </button>

            {loading ? (
              <p className="mt-4 text-sm text-[#7a6e66]">Reading your report…</p>
            ) : null}
            {error ? (
              <p className="mt-4 rounded-xl bg-[#fff0ee] px-4 py-3 text-sm text-[#9d4e36]">
                {error}
              </p>
            ) : null}
            {importedScore != null ? (
              <p className="mt-4 rounded-xl bg-[#f0f6f2] px-4 py-3 text-sm text-[#2c4a32]">
                Imported total score: <span className="font-semibold">{importedScore}</span>
              </p>
            ) : null}

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="w-full rounded-full bg-[#2c2825] px-5 py-2.5 text-sm font-semibold text-white"
              >
                Go to dashboard
              </button>
              <button
                type="button"
                onClick={() => navigate('/study-plan')}
                className="w-full rounded-full border border-[#d4c9be] bg-white px-5 py-2.5 text-sm font-semibold text-[#2c2825]"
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
        <div className="rounded-2xl border border-white/40 bg-white/25 p-6 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl sm:p-8">
          <h1 className="onboarding-serif text-2xl font-semibold tracking-tight text-[#2c2825] sm:text-3xl">
            Diagnostics
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#7a6e66]">{blurb}</p>
          <div className="mt-8 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => navigate('/diagnostics/test')}
              className="w-full rounded-full bg-[#2c2825] px-5 py-2.5 text-sm font-semibold text-white"
            >
              Take diagnostic
            </button>
            <button
              type="button"
              onClick={() => navigate('/diagnostics?flow=import')}
              className="w-full rounded-full border border-[#d4c9be] bg-white px-5 py-2.5 text-sm font-semibold text-[#2c2825]"
            >
              Import PDF report
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="inline-flex w-fit text-sm font-semibold text-[#5f7f6a] underline-offset-4 hover:underline"
            >
              Back to dashboard
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
