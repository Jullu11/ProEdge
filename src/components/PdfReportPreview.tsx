import { useEffect, useState } from 'react'
import { getPdfPageCount, renderPdfPageImage } from '../utils/mcatPdfScore'

export function PdfReportPreview({
  file,
  fileName,
  excerpt,
  onReplace,
  onRemove,
}: {
  file: File | null
  fileName: string
  excerpt?: string | null
  onReplace?: () => void
  onRemove?: () => void
}) {
  const [pageCount, setPageCount] = useState(0)
  const [page, setPage] = useState(1)
  const [scale, setScale] = useState(1.25)
  const [image, setImage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(Boolean(file))
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (!file) {
      setPageCount(0)
      setPage(1)
      setImage(null)
      setError(null)
      setLoading(false)
      setFullscreen(false)
      return
    }
    setLoading(true)
    setError(null)
    getPdfPageCount(file)
      .then((count) => {
        if (cancelled) return
        setPageCount(count)
        setPage((current) => Math.min(Math.max(1, current), count || 1))
      })
      .catch((err) => {
        if (!cancelled) {
          setPageCount(0)
          setError(
            err instanceof Error ? err.message : 'Could not preview this PDF.',
          )
        }
      })
    return () => {
      cancelled = true
    }
  }, [file])

  useEffect(() => {
    let cancelled = false
    if (!file || pageCount < 1) {
      setImage(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    renderPdfPageImage(file, page, scale)
      .then((src) => {
        if (!cancelled) setImage(src)
      })
      .catch((err) => {
        if (!cancelled) {
          setImage(null)
          setError(
            err instanceof Error ? err.message : 'Could not preview this PDF.',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [file, page, pageCount, scale])

  const previewBody = (
    <div
      className={`space-y-3 overflow-auto rounded-xl bg-[var(--pe-panel-bg)] p-3 ${fullscreen ? 'max-h-[80vh]' : 'max-h-[28rem]'}`}
    >
      {loading ? (
        <p className="px-2 py-10 text-center text-sm pe-muted">
          Rendering PDF preview…
        </p>
      ) : error ? (
        <p className="px-2 py-10 text-center text-sm text-[var(--pe-error-fg)]">
          {error}
        </p>
      ) : image ? (
        <img
          src={image}
          alt={`${fileName} page ${page}`}
          className="mx-auto w-full rounded-lg bg-white shadow-sm"
          style={{ width: `${Math.round(scale * 80)}%` }}
        />
      ) : null}
    </div>
  )

  return (
    <section className="rounded-2xl pe-card sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="truncate text-sm font-semibold pe-accent">
          {fileName || 'Score report'}
        </p>
        <span className="shrink-0 text-xs pe-subtle">
          {file ? 'Uploaded PDF' : 'Saved report'}
        </span>
      </div>
      {file ? (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setScale((current) =>
                  Math.max(0.75, Number((current - 0.25).toFixed(2))),
                )
              }
              className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
            >
              Zoom out
            </button>
            <button
              type="button"
              onClick={() =>
                setScale((current) =>
                  Math.min(2.5, Number((current + 0.25).toFixed(2))),
                )
              }
              className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
            >
              Zoom in
            </button>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
            >
              Previous page
            </button>
            <button
              type="button"
              disabled={page >= pageCount}
              onClick={() =>
                setPage((current) => Math.min(pageCount, current + 1))
              }
              className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
            >
              Next page
            </button>
            <span className="self-center text-xs pe-muted">
              Page {pageCount ? page : 0} of {pageCount || 0}
            </span>
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
            >
              Full screen
            </button>
            {onReplace ? (
              <button
                type="button"
                onClick={onReplace}
                className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
              >
                Replace PDF
              </button>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                onClick={onRemove}
                className="pe-btn pe-btn-destructive rounded-full px-3 py-1 text-xs"
              >
                Remove PDF
              </button>
            ) : null}
          </div>
          {previewBody}
        </>
      ) : (
        <div className="rounded-xl bg-[var(--pe-card-bg-solid)] p-4">
          <p className="onboarding-serif text-2xl pe-heading">
            Saved score report
          </p>
          <p className="mt-3 text-sm leading-relaxed pe-text">
            {excerpt?.trim()
              ? excerpt
              : 'The original PDF is not stored after confirmation. You can still review and edit the confirmed scores.'}
          </p>
        </div>
      )}
      {fullscreen && file ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--pe-modal-overlay)] p-4">
          <div className="pe-modal max-h-[92vh] w-full max-w-5xl overflow-auto rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold pe-heading">
                {fileName} · page {page} of {pageCount}
              </p>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="pe-btn pe-btn-secondary rounded-full px-3 py-1 text-xs"
              >
                Close
              </button>
            </div>
            {previewBody}
          </div>
        </div>
      ) : null}
    </section>
  )
}
