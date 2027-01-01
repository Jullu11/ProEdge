export const ALLOWED_CALENDAR_RETURN_PATHS = [
  '/onboarding',
  '/study-plan',
  '/calendar',
] as const

export type CalendarReturnPath = (typeof ALLOWED_CALENDAR_RETURN_PATHS)[number]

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

export function currentCalendarReturnPath(
  pathname = typeof window === 'undefined' ? '/calendar' : window.location.pathname,
): CalendarReturnPath {
  return sanitizeCalendarReturnPath(pathname) ?? '/calendar'
}

export function googleOAuthMessage(
  flag: string | null,
  reason: string | null,
): string | null {
  if (!flag) return null
  if (flag === 'connected') {
    return 'Google Calendar connected. Study windows now follow your real schedule.'
  }
  if (flag === 'cancelled' || reason === 'cancelled' || reason === 'access_denied') {
    return 'Google Calendar authorization was cancelled. You can retry or continue without it.'
  }
  if (flag === 'unconfigured') {
    return 'Google Calendar is not configured on the API yet.'
  }
  if (reason === 'expired_state') {
    return 'Google Calendar authorization expired. Connect again to continue.'
  }
  if (flag === 'error') {
    return 'Google Calendar connect did not finish. Try again or continue without it.'
  }
  return null
}

export function stripGoogleOAuthParams(
  params: URLSearchParams,
): URLSearchParams {
  const next = new URLSearchParams(params)
  next.delete('google')
  next.delete('reason')
  return next
}
