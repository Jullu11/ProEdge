import { useState } from 'react'
import { useGoogleCalendar } from '../context/useGoogleCalendar'
import { upcomingDates } from '../lib/googleCalendarAvailability'

type Props = {
  hoursPerDay: number
  returnTo?: string
  onboardingStep?: number
  beforeRedirect?: () => Promise<void>
  windowStart?: number
  windowEnd?: number
  showWindows?: boolean
}

export function GoogleCalendarConnectCard({
  hoursPerDay,
  returnTo,
  onboardingStep,
  beforeRedirect,
  windowStart,
  windowEnd,
  showWindows = false,
}: Props) {
  const {
    status,
    loading,
    error,
    events,
    connected,
    connect,
    disconnect,
    availabilityForDates,
  } = useGoogleCalendar()
  const [busy, setBusy] = useState(false)

  const today = new Date()
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const todayAvailability = availabilityForDates(
    [todayIso],
    hoursPerDay,
    windowStart,
    windowEnd,
  )?.days[0]
  const upcoming = showWindows
    ? availabilityForDates(
        upcomingDates(7),
        hoursPerDay,
        windowStart,
        windowEnd,
      )
    : null

  const onConnect = async () => {
    setBusy(true)
    try {
      await connect({ returnTo, step: onboardingStep, beforeRedirect })
    } catch {
      /* error is stored on the provider */
    } finally {
      setBusy(false)
    }
  }

  const onDisconnect = async () => {
    setBusy(true)
    try {
      await disconnect()
    } catch {
      /* provider stores the error */
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl pe-card p-5 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-6">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] pe-subtle">
        Google Calendar
      </p>
      <h2 className="onboarding-serif mt-2 text-xl font-semibold pe-heading">
        {connected
          ? 'Study time follows your real schedule'
          : 'Connect your calendar'}
      </h2>
      <p className="mt-2 text-sm leading-relaxed pe-muted">
        Optional. ProEdge reads busy blocks from Google Calendar and places MCAT
        work in the open windows, up to your {hoursPerDay} hr daily target.
      </p>

      {connected ? (
        <div className="mt-4 space-y-2 text-sm pe-text">
          <p>
            Connected
            {status.email ? ` as ${status.email}` : ''}
            {events.length > 0 ? ` · ${events.length} events loaded` : ''}
          </p>
          {todayAvailability ? (
            <p className="pe-accent">
              Today: {todayAvailability.usableHours}h usable
              {todayAvailability.busy.length > 0
                ? ` after ${todayAvailability.busy.length} busy block${todayAvailability.busy.length === 1 ? '' : 's'}`
                : ''}
              .
            </p>
          ) : null}
          {upcoming?.days?.length ? (
            <ul className="mt-3 space-y-1 text-xs pe-muted">
              {upcoming.days.map((day) => (
                <li key={day.date}>
                  {day.date}:{' '}
                  {day.freeWindows.length > 0
                    ? day.freeWindows
                        .map((w) => `${w.startLabel}–${w.endLabel}`)
                        .join(', ')
                    : 'no free study window'}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-xs pe-subtle">
          {status.configured
            ? 'You will be asked to allow calendar access. You can also continue with weekly study days only.'
            : 'Add a Google OAuth client ID first. Setup steps are in docs/GOOGLE_CALENDAR.md.'}
        </p>
      )}

      {error ? (
        <p className="mt-3 rounded-xl bg-[var(--pe-error-bg)] px-4 py-3 text-sm text-[var(--pe-error-fg)]">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {connected ? (
          <button
            type="button"
            onClick={() => void onDisconnect()}
            disabled={busy || loading}
            className="pe-btn pe-btn-secondary rounded-full px-5 py-2.5 text-sm"
          >
            {busy ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void onConnect()}
            disabled={busy || loading}
            className="pe-btn pe-btn-primary calendar-primary-btn rounded-full px-5 py-2.5 text-sm shadow-sm"
          >
            {busy || loading ? 'Checking calendar…' : 'Connect Google Calendar'}
          </button>
        )}
      </div>
    </section>
  )
}
