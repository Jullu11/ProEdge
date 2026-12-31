export function newReviewId(prefix = 'rv'): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return uuid
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function addDaysIso(fromIso: string, days: number): string {
  const d = new Date(fromIso)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString()
}

export function isDue(
  dueAt: string,
  nowIso = new Date().toISOString(),
): boolean {
  return dueAt <= nowIso
}
