/** Pure metric helpers used by tests and mirrored by the backend engine. */

export function accuracyPercent(correct: number, total: number): number | null {
  if (total <= 0) return null
  return Math.round((correct / total) * 1000) / 10
}

export function scoreImprovement(
  first: number | null,
  latest: number | null,
): number | null {
  if (first == null || latest == null) return null
  return latest - first
}

export function targetGap(
  current: number | null,
  target: number | null,
): number | null {
  if (current == null || target == null) return null
  return target - current
}

export function studyConsistencyPercent(
  completed: number,
  planned: number,
): number | null {
  if (planned <= 0) return null
  return Math.round((completed / planned) * 1000) / 10
}

export function confidenceAccuracyPercent(
  confidentCorrect: number,
  confidentTotal: number,
): number | null {
  if (confidentTotal <= 0) return null
  return Math.round((confidentCorrect / confidentTotal) * 1000) / 10
}

export function reviewRetentionPercent(
  laterCorrect: number,
  originalMissedReviewed: number,
): number | null {
  if (originalMissedReviewed <= 0) return null
  return Math.round((laterCorrect / originalMissedReviewed) * 1000) / 10
}

export function averageResponseTimeMs(times: number[]): number | null {
  const usable = times.filter((t) => Number.isFinite(t) && t > 0)
  if (!usable.length) return null
  return Math.round(usable.reduce((a, b) => a + b, 0) / usable.length)
}

export function topicAccuracyPercent(
  correct: number,
  attempts: number,
): number | null {
  return accuracyPercent(correct, attempts)
}
