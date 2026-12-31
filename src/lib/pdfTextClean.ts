/** Collapse whitespace and strip control characters from extracted PDF/OCR text. */
export function cleanPdfText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]+\n/g, '\n')
    .trim()
}

const MIN_USABLE_CHARS = 80

/** True when extracted text is long enough to attempt score parsing. */
export function isUsablePdfText(text: string): boolean {
  const compact = cleanPdfText(text).replace(/\s+/g, '')
  if (compact.length < MIN_USABLE_CHARS) return false
  const letters = compact.replace(/[^A-Za-z0-9]/g, '')
  return letters.length >= 40
}

export async function hashReportText(text: string): Promise<string> {
  const data = new TextEncoder().encode(cleanPdfText(text))
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
