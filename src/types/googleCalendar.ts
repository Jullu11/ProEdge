export type GoogleCalendarEvent = {
  id: string
  title: string
  /** ISO datetime, or YYYY-MM-DD for all-day events */
  start: string
  /** ISO datetime, or exclusive YYYY-MM-DD for all-day events */
  end: string
  allDay: boolean
  busy: boolean
}

export type LabeledWindow = {
  startLabel: string
  endLabel: string
  hours: number
  startMin: number
  endMin: number
}

export type BusyBlock = {
  title: string
  startLabel: string
  endLabel: string
}

export type DayAvailability = {
  date: string
  busy: BusyBlock[]
  freeWindows: LabeledWindow[]
  /** Free windows truncated so scheduled study time cannot exceed usableHours. */
  studyWindows: LabeledWindow[]
  freeHours: number
  usableHours: number
  canStudy: boolean
}

export type ScheduleAvailability = {
  connected: boolean
  hoursPerDay: number
  days: DayAvailability[]
}

export type GoogleCalendarConnectionStatus = {
  configured: boolean
  connected: boolean
  email?: string | null
  source: 'backend' | 'browser' | 'none'
}
