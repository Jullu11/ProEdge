import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { createWorker } from 'tesseract.js'
import { cleanPdfText, isUsablePdfText } from '../lib/pdfTextClean'

let workerConfigured = false

function ensureWorker() {
  if (!workerConfigured) {
    GlobalWorkerOptions.workerSrc = pdfWorker
    workerConfigured = true
  }
}

export type PdfExtractProgress = {
  stage: 'pdfjs' | 'ocr' | 'clean'
  message: string
  page?: number
  pageCount?: number
}

export type PdfExtractResult = {
  text: string
  method: 'pdfjs' | 'ocr'
  pageCount: number
}

const MAX_OCR_PAGES = 12
const MAX_OCR_MS = 90_000
const OCR_SCALE = 2

export async function extractPdfPlainText(file: File): Promise<string> {
  const data = await file.arrayBuffer()
  return pdfToPlainText(data)
}

async function loadPdf(data: ArrayBuffer) {
  ensureWorker()
  return getDocument({ data: new Uint8Array(data) }).promise
}

export async function getPdfPageCount(file: File): Promise<number> {
  const data = await file.arrayBuffer()
  const pdf = await loadPdf(data)
  return pdf.numPages
}

export async function renderPdfPageImage(
  file: File,
  pageNumber: number,
  scale = 1.25,
): Promise<string> {
  const data = await file.arrayBuffer()
  const pdf = await loadPdf(data)
  const page = await pdf.getPage(
    Math.min(Math.max(1, pageNumber), pdf.numPages),
  )
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Could not preview this PDF page.')
  }
  await page.render({ canvasContext: context, viewport }).promise
  return canvas.toDataURL('image/png')
}

export async function renderPdfPageImages(
  file: File,
  maxPages = 4,
): Promise<string[]> {
  const pageCount = Math.min(await getPdfPageCount(file), maxPages)
  const images: string[] = []
  for (let i = 1; i <= pageCount; i++) {
    images.push(await renderPdfPageImage(file, i, 1.25))
  }
  return images
}

async function pdfDocumentToPlainText(
  pdf: Awaited<ReturnType<typeof loadPdf>>,
): Promise<string> {
  const parts: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const textContent = await page.getTextContent()
    for (const item of textContent.items) {
      if (item && typeof item === 'object' && 'str' in item) {
        const s = (item as { str: string }).str
        if (s) parts.push(s)
      }
    }
    parts.push('\n')
  }
  return parts.join(' ')
}

async function pdfToPlainText(data: ArrayBuffer): Promise<string> {
  const pdf = await loadPdf(data)
  return pdfDocumentToPlainText(pdf)
}

async function renderPageToCanvas(
  page: Awaited<ReturnType<Awaited<ReturnType<typeof loadPdf>>['getPage']>>,
): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale: OCR_SCALE })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) {
    throw new Error('Could not create a canvas to read this PDF page.')
  }
  await page.render({ canvasContext: context, viewport }).promise
  return canvas
}

/**
 * PDF.js text first; if the text is empty or too thin, rasterize pages and OCR with Tesseract.js.
 * Does not invent scores. Throws if neither path yields usable text.
 */
export async function extractPdfTextWithOcrFallback(
  file: File,
  onProgress?: (progress: PdfExtractProgress) => void,
): Promise<PdfExtractResult> {
  const data = await file.arrayBuffer()
  onProgress?.({ stage: 'pdfjs', message: 'Reading PDF text…' })

  let pdfjsText = ''
  let pageCount = 0
  let pdf: Awaited<ReturnType<typeof loadPdf>>
  try {
    pdf = await loadPdf(data)
    pageCount = pdf.numPages
    pdfjsText = await pdfDocumentToPlainText(pdf)
  } catch {
    throw new Error(
      'Could not read that PDF. It may be encrypted; try another export or download.',
    )
  }

  const cleanedPdfjs = cleanPdfText(pdfjsText)
  if (isUsablePdfText(cleanedPdfjs)) {
    onProgress?.({ stage: 'clean', message: 'Cleaning extracted text…' })
    return { text: cleanedPdfjs, method: 'pdfjs', pageCount }
  }

  onProgress?.({
    stage: 'ocr',
    message: 'Text is missing or too thin. Starting OCR…',
    pageCount,
  })

  const pagesToRead = Math.min(pdf.numPages, MAX_OCR_PAGES)
  const started = Date.now()
  const worker = await createWorker('eng')
  const ocrParts: string[] = []

  try {
    for (let i = 1; i <= pagesToRead; i++) {
      if (Date.now() - started > MAX_OCR_MS) {
        throw new Error(
          'OCR took too long on this scan. Try a shorter PDF or a text-based export.',
        )
      }
      onProgress?.({
        stage: 'ocr',
        message: `Reading page ${i} of ${pagesToRead}`,
        page: i,
        pageCount: pagesToRead,
      })
      const page = await pdf.getPage(i)
      const canvas = await renderPageToCanvas(page)
      const result = await worker.recognize(canvas)
      if (result.data.text) ocrParts.push(result.data.text)
    }
  } finally {
    await worker.terminate()
  }

  if (pdf.numPages > MAX_OCR_PAGES) {
    ocrParts.push(
      `\n[OCR stopped after ${MAX_OCR_PAGES} pages to keep the browser responsive.]`,
    )
  }

  onProgress?.({ stage: 'clean', message: 'Cleaning OCR text…' })
  const cleanedOcr = cleanPdfText(ocrParts.join('\n'))
  if (!isUsablePdfText(cleanedOcr)) {
    throw new Error(
      'Could not read usable text from this PDF, even with OCR. Try a clearer scan or a text-based score report.',
    )
  }

  return { text: cleanedOcr, method: 'ocr', pageCount: pdf.numPages }
}

/** Heuristic: find MCAT total (scaled 472–528) from AAMC-style report text. */
export function parseMcatTotalScoreFromText(text: string): number | null {
  const normalized = text.replace(/\s+/g, ' ')
  const labeled = [
    /Total\s+Score\s*[:#]?\s*(\d{3})\b/i,
    /MCAT\s+Total\s*[:#]?\s*(\d{3})\b/i,
    /Total\s*MCAT\s+Score\s*[:#]?\s*(\d{3})\b/i,
    /Overall\s+Score\s*[:#]?\s*(\d{3})\b/i,
  ]
  for (const re of labeled) {
    const m = normalized.match(re)
    if (m) {
      const n = Number.parseInt(m[1], 10)
      if (n >= 472 && n <= 528) return n
    }
  }

  const lower = normalized.toLowerCase()
  const idx = lower.search(/\btotal\b/)
  if (idx >= 0) {
    const window = normalized.slice(idx, idx + 120)
    const m = window.match(/\b(47[2-9]|4[89]\d|5[01]\d|52[0-8])\b/)
    if (m) {
      const n = Number.parseInt(m[1], 10)
      if (n >= 472 && n <= 528) return n
    }
  }

  const candidates = normalized.match(/\b(47[2-9]|4[89]\d|5[01]\d|52[0-8])\b/g)
  if (candidates?.length) {
    const scores = candidates
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => n >= 472 && n <= 528)
    if (scores.length === 1) return scores[0]
    if (scores.length > 1) {
      const counts = new Map<number, number>()
      for (const s of scores) counts.set(s, (counts.get(s) ?? 0) + 1)
      let best = scores[0]
      let bestC = 0
      for (const [v, c] of counts) {
        if (c > bestC || (c === bestC && v > best)) {
          best = v
          bestC = c
        }
      }
      return best
    }
  }

  return null
}

export type PdfScoreResult = {
  score: number | null
  /** Short excerpt for debugging / “couldn’t find score” */
  excerpt: string
}

export async function extractMcatTotalFromPdfFile(
  file: File,
): Promise<PdfScoreResult> {
  const extracted = await extractPdfTextWithOcrFallback(file)
  const excerpt = extracted.text.replace(/\s+/g, ' ').trim().slice(0, 800)
  const score = parseMcatTotalScoreFromText(extracted.text)
  return { score, excerpt }
}
