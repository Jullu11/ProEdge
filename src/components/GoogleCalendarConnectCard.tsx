import { useState } from 'react'
import { useGoogleCalendar } from '../context/useGoogleCalendar'

type Props = {
  hoursPerDay: number
}

export function GoogleCalendarConnectCard({ hoursPerDay }: Props) {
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
  const todayAvailability = availabilityForDates([todayIso], hoursPerDay)?.days[0]

  const onConnect = async () => {
    setBusy(true)
    try {
      await connect()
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
    <section className="rounded-2xl border border-white/40 bg-white/25 p-5 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl sm:p-6">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[#9a8b7e]">
        Google Calendar
      </p>
      <h2 className="onboarding-serif mt-2 text-xl font-semibold text-[#2c2825]">
        {connected ? 'Study time follows your real schedule' : 'Connect your calendar'}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-[#7a6e66]">
        ProEdge reads busy blocks from Google Calendar and places MCAT work in
        the open windows, up to your {hoursPerDay} hr daily target.
      </p>

      {connected ? (
        <div className="mt-4 space-y-2 text-sm text-[#3d3835]">
          <p>
            Connected
            {status.email ? ` as ${status.email}` : ''}
            {events.length > 0 ? ` · ${events.length} events loaded` : ''}
          </p>
          {todayAvailability ? (
            <p className="text-[#5f7f6a]">
              Today: {todayAvailability.usableHours}h usable
              {todayAvailability.busy.length > 0
                ? ` after ${todayAvailability.busy.length} busy block${todayAvailability.busy.length === 1 ? '' : 's'}`
                : ''}
              .
            </p>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-xs text-[#9a8b7e]">
          {status.configured
            ? 'You will be asked to allow calendar access. ProEdge does not change existing events unless you add study blocks.'
            : 'Add a Google OAuth client ID first. Setup steps are in docs/GOOGLE_CALENDAR.md.'}
        </p>
      )}

      {error ? (
        <p className="mt-3 rounded-xl bg-[#fff0ee] px-4 py-3 text-sm text-[#9d4e36]">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {connected ? (
          <button
            type="button"
            onClick={() => void onDisconnect()}
            disabled={busy || loading}
            className="rounded-full border border-[#d4c9be] bg-white px-5 py-2.5 text-sm font-semibold text-[#2c2825] transition hover:bg-[#faf7f3] disabled:opacity-50"
          >
            {busy ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void onConnect()}
            disabled={busy || loading}
            className="calendar-primary-btn rounded-full px-5 py-2.5 text-sm font-semibold shadow-sm transition disabled:opacity-50"
          >
            {busy || loading ? 'Checking calendar…' : 'Connect Google Calendar'}
          </button>
        )}
      </div>
    </section>
  )
}
