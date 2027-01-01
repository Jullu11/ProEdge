export const ALLOWED_CALENDAR_RETURN_PATHS = [
  '/onboarding',
  '/study-plan',
  '/calendar',
] as const

export type CalendarReturnPath = (typeof ALLOWED_CALENDAR_RETURN_PATHS)[number]

export type ConsumedOAuthState = {
  userId: string
  returnPath: CalendarReturnPath
  onboardingStep: number | null
  expired: boolean
}

const ALLOWED = new Set<string>(ALLOWED_CALENDAR_RETURN_PATHS)

export function sanitizeCalendarReturnPath(
  raw: unknown,
): CalendarReturnPath | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null
  if (trimmed.includes('://') || trimmed.includes('\\')) return null
  const pathOnly = trimmed.split('?')[0]?.split('#')[0] ?? ''
  if (!ALLOWED.has(pathOnly)) return null
  return pathOnly as CalendarReturnPath
}

export function fallbackCalendarReturnPath(): CalendarReturnPath {
  return '/onboarding'
}

export function calendarFrontendRedirect(
  frontendOrigin: string,
  path: string,
  query: Record<string, string | number | null | undefined>,
): string {
  const origin = frontendOrigin.replace(/\/$/, '')
  const safePath =
    sanitizeCalendarReturnPath(path) ??
    (path === '/dashboard' ? '/dashboard' : fallbackCalendarReturnPath())
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value == null || value === '') continue
    params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `${origin}${safePath}?${qs}` : `${origin}${safePath}`
}

export function parseOnboardingStep(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > 4) return null
  return n
}
