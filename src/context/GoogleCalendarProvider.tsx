import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  connectBrowserGoogleCalendar,
  currentCalendarUserEmail,
  disconnectGoogleCalendar,
  fetchGoogleCalendarEvents,
  fetchGoogleCalendarStatus,
  isBrowserGoogleCalendarConfigured,
  loadCachedGoogleEvents,
  startBackendGoogleConnect,
} from '../lib/googleCalendarClient'
import { buildScheduleAvailability } from '../lib/googleCalendarAvailability'
import { currentCalendarReturnPath } from '../lib/googleOAuthReturn'
import type {
  GoogleCalendarConnectionStatus,
  GoogleCalendarEvent,
} from '../types/googleCalendar'
import { GoogleCalendarContext } from './google-calendar-context'
import { useAuth } from './useAuth'

const defaultStatus: GoogleCalendarConnectionStatus = {
  configured: false,
  connected: false,
  source: 'none',
}

function defaultRange(): { timeMin: string; timeMax: string } {
  const start = new Date()
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  const end = new Date()
  end.setHours(0, 0, 0, 0)
  end.setDate(end.getDate() + 42)
  return { timeMin: start.toISOString(), timeMax: end.toISOString() }
}

export function GoogleCalendarProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userEmail = user?.email ?? null
  const [status, setStatus] =
    useState<GoogleCalendarConnectionStatus>(defaultStatus)
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshStatus = useCallback(async () => {
    const next = await fetchGoogleCalendarStatus()
    setStatus(next)
    return next
  }, [])

  const refresh = useCallback(async (timeMin: string, timeMax: string) => {
    const nextEvents = await fetchGoogleCalendarEvents(timeMin, timeMax)
    setEvents(nextEvents)
    return nextEvents
  }, [])

  useEffect(() => {
    let cancelled = false
    setError(null)
    setLoading(true)
    setStatus(defaultStatus)
    setEvents(userEmail ? loadCachedGoogleEvents() : [])

    if (
      !userEmail ||
      currentCalendarUserEmail() !== userEmail.trim().toLowerCase()
    ) {
      setLoading(false)
      return
    }

    ;(async () => {
      try {
        const next = await refreshStatus()
        if (cancelled) return
        if (next.connected) {
          const range = defaultRange()
          await refresh(range.timeMin, range.timeMax)
        } else {
          setEvents([])
        }
      } catch (err) {
        if (!cancelled) {
          setEvents([])
          setError(
            err instanceof Error
              ? err.message
              : 'Could not load Google Calendar',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refresh, refreshStatus, userEmail])

  const connect = useCallback(async (opts?: {
    returnTo?: string
    step?: number
    beforeRedirect?: () => Promise<void>
  }) => {
    setError(null)
    const current = await refreshStatus()
    if (current.source === 'backend' && current.configured) {
      await opts?.beforeRedirect?.()
      await startBackendGoogleConnect({
        returnTo: opts?.returnTo ?? currentCalendarReturnPath(),
        step: opts?.step,
      })
      return
    }
    if (isBrowserGoogleCalendarConfigured()) {
      await connectBrowserGoogleCalendar()
      const next = await refreshStatus()
      setStatus({ ...next, connected: true, source: 'browser' })
      const range = defaultRange()
      await refresh(range.timeMin, range.timeMax)
      return
    }
    throw new Error(
      'Google Calendar is not configured yet. Add a Google OAuth client ID (see docs/GOOGLE_CALENDAR.md).',
    )
  }, [refresh, refreshStatus])

  const disconnect = useCallback(async () => {
    setError(null)
    await disconnectGoogleCalendar()
    setEvents([])
    setStatus(await fetchGoogleCalendarStatus())
  }, [])

  const availabilityForDates = useCallback(
    (
      dates: string[],
      hoursPerDay: number,
      windowStart?: number,
      windowEnd?: number,
    ) => {
      if (!status.connected) return null
      return buildScheduleAvailability(
        events,
        dates,
        hoursPerDay,
        windowStart,
        windowEnd,
      )
    },
    [events, status.connected],
  )

  const value = useMemo(
    () => ({
      status,
      loading,
      error,
      events,
      connected: status.connected,
      connect: async (opts?: {
        returnTo?: string
        step?: number
        beforeRedirect?: () => Promise<void>
      }) => {
        try {
          await connect(opts)
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Could not connect Google Calendar'
          setError(message)
          throw err
        }
      },
      disconnect,
      refresh,
      availabilityForDates,
      clearError: () => setError(null),
    }),
    [
      availabilityForDates,
      connect,
      disconnect,
      error,
      events,
      loading,
      refresh,
      status,
    ],
  )

  return (
    <GoogleCalendarContext.Provider value={value}>
      {children}
    </GoogleCalendarContext.Provider>
  )
}
