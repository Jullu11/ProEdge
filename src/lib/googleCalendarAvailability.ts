import type {
  BusyBlock,
  DayAvailability,
  GoogleCalendarEvent,
  LabeledWindow,
  ScheduleAvailability,
} from '../types/googleCalendar'

/** Default study window used when reading Google Calendar busy time. */
export const STUDY_DAY_START_MIN = 8 * 60
export const STUDY_DAY_END_MIN = 22 * 60
const MIN_FREE_WINDOW_MIN = 30
const MIN_STUDY_HOURS = 1

type MinuteRange = { start: number; end: number }

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

export function minutesToLabel(total: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, Math.round(total)))
  const h24 = Math.floor(clamped / 60) % 24
  const m = clamped % 60
  const suffix = h24 >= 12 ? 'pm' : 'am'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return m === 0 ? `${h12}${suffix}` : `${h12}:${pad(m)}${suffix}`
}

const ASSIGNED_SLOT_PREFIX =
  /^\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*[–-]\s*\d{1,2}(?::\d{2})?\s*(?:am|pm):\s+/i

export function stripAssignedSlotPrefix(title: string): string {
  return title.replace(ASSIGNED_SLOT_PREFIX, '')
}

export function hasAssignedSlotPrefix(title: string): boolean {
  return ASSIGNED_SLOT_PREFIX.test(title)
}

function minutesFromDayStart(instant: Date, date: string, edge: 'start' | 'end'): number {
  const dayStart = parseLocalDate(date)
  const dayEnd = parseLocalDate(addDaysIso(date, 1))
  if (edge === 'start') {
    if (instant <= dayStart) return 0
    return instant.getHours() * 60 + instant.getMinutes()
  }
  if (instant >= dayEnd) return 24 * 60
  return instant.getHours() * 60 + instant.getMinutes()
}

function isoDateFromLocal(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

function addDaysIso(iso: string, days: number): string {
  const d = parseLocalDate(iso)
  d.setDate(d.getDate() + days)
  return isoDateFromLocal(d)
}

function roundHours(mins: number): number {
  return Math.round((mins / 60) * 10) / 10
}

function mergeRanges(ranges: MinuteRange[]): MinuteRange[] {
  const sorted = ranges
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start)
  const out: MinuteRange[] = []
  for (const range of sorted) {
    const last = out[out.length - 1]
    if (!last || range.start > last.end) {
      out.push({ ...range })
    } else {
      last.end = Math.max(last.end, range.end)
    }
  }
  return out
}

function invertRanges(
  busy: MinuteRange[],
  windowStart: number,
  windowEnd: number,
): MinuteRange[] {
  const free: MinuteRange[] = []
  let cursor = windowStart
  for (const block of busy) {
    if (block.start > cursor) {
      free.push({ start: cursor, end: Math.min(block.start, windowEnd) })
    }
    cursor = Math.max(cursor, block.end)
    if (cursor >= windowEnd) break
  }
  if (cursor < windowEnd) free.push({ start: cursor, end: windowEnd })
  return free.filter((r) => r.end - r.start >= MIN_FREE_WINDOW_MIN)
}

function eventTouchesDate(event: GoogleCalendarEvent, date: string): boolean {
  if (!event.busy) return false
  if (event.allDay) {
    const start = event.start.slice(0, 10)
    const end = event.end.slice(0, 10)
    return date >= start && date < end
  }
  const start = new Date(event.start)
  const end = new Date(event.end)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return false
  const dayStart = parseLocalDate(date)
  const dayEnd = parseLocalDate(addDaysIso(date, 1))
  return start < dayEnd && end > dayStart
}

function busyMinutesOnDate(
  event: GoogleCalendarEvent,
  date: string,
  windowStart = STUDY_DAY_START_MIN,
  windowEnd = STUDY_DAY_END_MIN,
): MinuteRange | null {
  if (!eventTouchesDate(event, date)) return null
  if (event.allDay) {
    return { start: windowStart, end: windowEnd }
  }
  const dayStart = parseLocalDate(date)
  const start = new Date(event.start)
  const end = new Date(event.end)
  const startMin = Math.max(
    windowStart,
    Math.round((start.getTime() - dayStart.getTime()) / 60_000),
  )
  const endMin = Math.min(
    windowEnd,
    Math.round((end.getTime() - dayStart.getTime()) / 60_000),
  )
  if (endMin <= startMin) return null
  return { start: startMin, end: endMin }
}

function labelWindow(range: MinuteRange): LabeledWindow {
  return {
    startLabel: minutesToLabel(range.start),
    endLabel: minutesToLabel(range.end),
    hours: roundHours(range.end - range.start),
    startMin: range.start,
    endMin: range.end,
  }
}

function localDateTimeIso(date: string, minutes: number): string {
  const d = parseLocalDate(date)
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return d.toISOString()
}

/** Keep earliest free time, but never more than the day's usable study hours. */
export function capWindowsToUsableHours(
  windows: LabeledWindow[],
  usableHours: number,
): LabeledWindow[] {
  let remaining = Math.round(Math.max(0, usableHours) * 60)
  const capped: LabeledWindow[] = []
  for (const window of windows) {
    if (remaining < MIN_FREE_WINDOW_MIN) break
    const length = Math.max(0, window.endMin - window.startMin)
    if (length < MIN_FREE_WINDOW_MIN) continue
    const take = Math.min(length, remaining)
    if (take < MIN_FREE_WINDOW_MIN) break
    capped.push(labelWindow({ start: window.startMin, end: window.startMin + take }))
    remaining -= take
  }
  return capped
}

export function scheduledStudyHours(windows: LabeledWindow[]): number {
  return roundHours(
    windows.reduce((sum, window) => sum + (window.endMin - window.startMin), 0),
  )
}

function windowsForScheduling(day: DayAvailability): LabeledWindow[] {
  if (day.studyWindows?.length) return day.studyWindows
  return capWindowsToUsableHours(day.freeWindows, day.usableHours)
}

export function studyBlocksForDay(
  day: DayAvailability,
  titles: string[],
): { title: string; startIso: string; endIso: string }[] {
  const windows = windowsForScheduling(day)
  const blocks: { title: string; startIso: string; endIso: string }[] = []
  let windowIndex = 0
  let cursor = windows[0]?.startMin ?? STUDY_DAY_START_MIN
  const remaining = [...titles]
  while (remaining.length > 0 && windowIndex < windows.length) {
    const window = windows[windowIndex]
    if (!window) break
    if (cursor < window.startMin) cursor = window.startMin
    const slot = Math.min(60, window.endMin - cursor)
    if (slot < 25) {
      windowIndex += 1
      cursor = windows[windowIndex]?.startMin ?? cursor
      continue
    }
    const title = remaining.shift()
    if (!title) break
    blocks.push({
      title,
      startIso: localDateTimeIso(day.date, cursor),
      endIso: localDateTimeIso(day.date, cursor + slot),
    })
    cursor += slot
  }
  return blocks
}

export function availabilityForDate(
  events: GoogleCalendarEvent[],
  date: string,
  hoursPerDay: number,
  windowStart = STUDY_DAY_START_MIN,
  windowEnd = STUDY_DAY_END_MIN,
): DayAvailability {
  const dayEvents = events.filter((event) => eventTouchesDate(event, date))
  const busyRanges = mergeRanges(
    dayEvents
      .map((event) => busyMinutesOnDate(event, date, windowStart, windowEnd))
      .filter((range): range is MinuteRange => range != null),
  )
  const freeRanges = invertRanges(busyRanges, windowStart, windowEnd)
  const freeHours = roundHours(
    freeRanges.reduce((sum, range) => sum + (range.end - range.start), 0),
  )
  const cap = Math.max(0, hoursPerDay)
  const usableHours = Math.min(cap || freeHours, freeHours)
  const freeWindows = freeRanges.map(labelWindow)
  const studyWindows = capWindowsToUsableHours(freeWindows, usableHours)
  const busy: BusyBlock[] = dayEvents.map((event) => {
    if (event.allDay) {
      return { title: event.title, startLabel: 'all day', endLabel: 'all day' }
    }
    const start = new Date(event.start)
    const end = new Date(event.end)
    return {
      title: event.title,
      startLabel: minutesToLabel(minutesFromDayStart(start, date, 'start')),
      endLabel: minutesToLabel(minutesFromDayStart(end, date, 'end')),
    }
  })

  return {
    date,
    busy,
    freeWindows,
    studyWindows,
    freeHours,
    usableHours,
    canStudy: usableHours >= MIN_STUDY_HOURS,
  }
}

export function buildScheduleAvailability(
  events: GoogleCalendarEvent[],
  dates: string[],
  hoursPerDay: number,
  windowStart = STUDY_DAY_START_MIN,
  windowEnd = STUDY_DAY_END_MIN,
): ScheduleAvailability {
  return {
    connected: true,
    hoursPerDay,
    days: dates.map((date) =>
      availabilityForDate(events, date, hoursPerDay, windowStart, windowEnd),
    ),
  }
}

export function datesInRange(
  startIso: string,
  endIsoExclusive: string,
): string[] {
  const out: string[] = []
  let cursor = startIso
  while (cursor < endIsoExclusive) {
    out.push(cursor)
    cursor = addDaysIso(cursor, 1)
  }
  return out
}

export function upcomingDates(numDays: number, from = new Date()): string[] {
  const start = new Date(from)
  start.setHours(0, 0, 0, 0)
  const dates: string[] = []
  for (let i = 0; i < numDays; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    dates.push(isoDateFromLocal(d))
  }
  return dates
}

export function monthDateRange(
  year: number,
  month: number,
): {
  timeMin: string
  timeMax: string
  dates: string[]
} {
  const start = new Date(year, month, 1)
  const end = new Date(year, month + 1, 1)
  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    dates: datesInRange(isoDateFromLocal(start), isoDateFromLocal(end)),
  }
}

export function taskCountForHours(usableHours: number, maxTasks = 6): number {
  if (usableHours < MIN_STUDY_HOURS) return 0
  if (usableHours < 2) return Math.min(2, maxTasks)
  if (usableHours < 3.5) return Math.min(4, maxTasks)
  return maxTasks
}

export function formatDayAvailabilityLine(day: DayAvailability): string {
  const busy =
    day.busy.length > 0
      ? day.busy
          .map((b) =>
            b.startLabel === 'all day'
              ? `${b.title} (all day)`
              : `${b.startLabel}–${b.endLabel} ${b.title}`,
          )
          .join('; ')
      : 'none'
  const free =
    day.freeWindows.length > 0
      ? day.freeWindows
          .map((w) => `${w.startLabel}–${w.endLabel} (${w.hours}h)`)
          .join(', ')
      : 'none'
  const studyWindows =
    day.studyWindows ?? capWindowsToUsableHours(day.freeWindows, day.usableHours)
  const study =
    studyWindows.length > 0
      ? studyWindows
          .map((w) => `${w.startLabel}–${w.endLabel} (${w.hours}h)`)
          .join(', ')
      : 'none'
  const action = day.canStudy
    ? `plan at most ${day.usableHours}h`
    : 'skip or keep to a 20-min Anki recap only'
  return `${day.date}: ${day.usableHours}h usable / ${day.freeHours}h free. Busy: ${busy}. Free: ${free}. Study windows (capped): ${study}. ${action}.`
}

export function availabilityPrompt(
  availability: ScheduleAvailability | null,
): string {
  if (!availability?.connected || availability.days.length === 0) {
    return 'Google Calendar is not connected. Use the questionnaire study days and hoursPerDay only.'
  }
  const lines = availability.days.map(formatDayAvailabilityLine)
  return [
    'GOOGLE CALENDAR AVAILABILITY (local time). Place study work only in the capped study windows.',
    'Do not schedule over busy blocks. Cap each day at usable hours even when free windows are longer.',
    'On days with less than 1 usable hour, skip heavy work.',
    ...lines,
  ].join('\n')
}

export function parseGoogleEvent(raw: unknown): GoogleCalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const id = typeof item.id === 'string' ? item.id : ''
  const title =
    typeof item.summary === 'string' && item.summary.trim()
      ? item.summary.trim()
      : 'Busy'
  const startObj =
    item.start && typeof item.start === 'object'
      ? (item.start as Record<string, unknown>)
      : null
  const endObj =
    item.end && typeof item.end === 'object'
      ? (item.end as Record<string, unknown>)
      : null
  if (!id || !startObj || !endObj) return null

  const allDay = typeof startObj.date === 'string'
  const start =
    (typeof startObj.dateTime === 'string' && startObj.dateTime) ||
    (typeof startObj.date === 'string' && startObj.date) ||
    ''
  const end =
    (typeof endObj.dateTime === 'string' && endObj.dateTime) ||
    (typeof endObj.date === 'string' && endObj.date) ||
    ''
  if (!start || !end) return null

  const transparency = item.transparency
  const status = item.status
  const attendees = Array.isArray(item.attendees) ? item.attendees : []
  const selfDeclined = attendees.some((row) => {
    if (!row || typeof row !== 'object') return false
    const a = row as Record<string, unknown>
    return a.self === true && a.responseStatus === 'declined'
  })

  return {
    id,
    title: title.slice(0, 180),
    start,
    end,
    allDay,
    busy:
      transparency !== 'transparent' && status !== 'cancelled' && !selfDeclined,
  }
}

export function assignSlotsToTitles(
  titles: string[],
  day: DayAvailability | undefined,
): string[] {
  const windows = day ? windowsForScheduling(day) : []
  if (!day || windows.length === 0) return titles
  return titles.map((title, index) => {
    const window = windows[Math.min(index, windows.length - 1)]
    if (!window) return title
    const bare = stripAssignedSlotPrefix(title)
    if (bare !== title) {
      return `${window.startLabel}–${window.endLabel}: ${bare}`
    }
    if (/^\d/.test(title) || title.includes('–') || /\d(am|pm)/i.test(title)) {
      return title
    }
    return `${window.startLabel}–${window.endLabel}: ${title}`
  })
}
