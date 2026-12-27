let pendingDiagnosticPdf: File | null = null

export function setPendingDiagnosticPdf(file: File | null) {
  pendingDiagnosticPdf = file
}

export function takePendingDiagnosticPdf(): File | null {
  const file = pendingDiagnosticPdf
  pendingDiagnosticPdf = null
  return file
}
