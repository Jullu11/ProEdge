import { createContext } from 'react'
import type {
  GoogleCalendarConnectionStatus,
  GoogleCalendarEvent,
  ScheduleAvailability,
} from '../types/googleCalendar'

export type GoogleCalendarContextValue = {
  status: GoogleCalendarConnectionStatus
  loading: boolean
  error: string | null
  events: GoogleCalendarEvent[]
  connected: boolean
  connect: (opts?: {
    returnTo?: string
    step?: number
    beforeRedirect?: () => Promise<void>
  }) => Promise<void>
  disconnect: () => Promise<void>
  refresh: (timeMin: string, timeMax: string) => Promise<GoogleCalendarEvent[]>
  availabilityForDates: (
    dates: string[],
    hoursPerDay: number,
    windowStart?: number,
    windowEnd?: number,
  ) => ScheduleAvailability | null
  clearError: () => void
}

export const GoogleCalendarContext =
  createContext<GoogleCalendarContextValue | null>(null)
