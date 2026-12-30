import { currentUserEmail } from './localSession'

let pendingDiagnosticPdf: { email: string; file: File } | null = null

export function setPendingDiagnosticPdf(file: File | null) {
  const email = currentUserEmail()
  pendingDiagnosticPdf = file && email ? { email, file } : null
}

export function takePendingDiagnosticPdf(): File | null {
  const email = currentUserEmail()
  const pending = pendingDiagnosticPdf
  pendingDiagnosticPdf = null
  if (!pending || !email || pending.email !== email) return null
  return pending.file
}

export function clearPendingDiagnosticPdf() {
  pendingDiagnosticPdf = null
}
