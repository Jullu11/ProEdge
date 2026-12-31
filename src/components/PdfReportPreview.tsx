import { useEffect, useState } from 'react'
import { renderPdfPageImages } from '../utils/mcatPdfScore'

export function PdfReportPreview({
  file,
  fileName,
  excerpt,
}: {
  file: File | null
  fileName: string
  excerpt?: string | null
}) {
  const [pages, setPages] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(file))

  useEffect(() => {
    let cancelled = false
    if (!file) {
      setPages([])
      setError(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    renderPdfPageImages(file)
      .then((images) => {
        if (!cancelled) setPages(images)
      })
      .catch((err) => {
        if (!cancelled) {
          setPages([])
          setError(err instanceof Error ? err.message : 'Could not preview this PDF.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [file])

  return (
    <section className="rounded-2xl border border-white/40 bg-white/30 p-4 backdrop-blur-xl sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="truncate text-sm font-semibold text-[#5f7f6a]">{fileName || 'Score report'}</p>
        <span className="shrink-0 text-xs text-[#9a8b7e]">
          {file ? 'Uploaded PDF' : 'Saved report'}
        </span>
      </div>
      {file ? (
        <div className="max-h-[28rem] space-y-3 overflow-auto rounded-xl bg-[#f7f4ef] p-3">
          {loading ? (
            <p className="px-2 py-10 text-center text-sm text-[#7a6e66]">Rendering PDF preview…</p>
          ) : error ? (
            <p className="px-2 py-10 text-center text-sm text-[#b91c1c]">{error}</p>
          ) : (
            pages.map((src, index) => (
              <img
                key={`${fileName}-page-${index + 1}`}
                src={src}
                alt={`${fileName} page ${index + 1}`}
                className="w-full rounded-lg bg-white shadow-sm"
              />
            ))
          )}
        </div>
      ) : (
        <div className="rounded-xl bg-white/80 p-4">
          <p className="onboarding-serif text-2xl text-[#2c2825]">Saved score report</p>
          <p className="mt-3 text-sm leading-relaxed text-[#3d3835]">
            {excerpt?.trim()
              ? excerpt
              : 'The original PDF is not stored after confirmation. You can still review and edit the confirmed scores.'}
          </p>
        </div>
      )}
    </section>
  )
}
