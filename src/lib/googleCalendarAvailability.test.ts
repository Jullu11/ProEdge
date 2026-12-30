import { describe, expect, it } from 'vitest'
import {
  assignSlotsToTitles,
  availabilityForDate,
  availabilityPrompt,
  buildScheduleAvailability,
  parseGoogleEvent,
  taskCountForHours,
} from './googleCalendarAvailability'
import type { GoogleCalendarEvent } from '../types/googleCalendar'

const classEvent: GoogleCalendarEvent = {
  id: 'class-1',
  title: 'Organic chemistry lecture',
  start: '2026-12-29T09:00:00',
  end: '2026-12-29T12:00:00',
  allDay: false,
  busy: true,
}

const labEvent: GoogleCalendarEvent = {
  id: 'lab-1',
  title: 'Lab',
  start: '2026-12-29T14:00:00',
  end: '2026-12-29T17:00:00',
  allDay: false,
  busy: true,
}

describe('google calendar availability', () => {
  it('subtracts busy blocks from the study window and caps usable hours', () => {
    const day = availabilityForDate([classEvent, labEvent], '2026-12-29', 4)
    expect(day.busy).toHaveLength(2)
    expect(day.freeHours).toBe(8)
    expect(day.usableHours).toBe(4)
    expect(day.canStudy).toBe(true)
    expect(day.freeWindows.map((w) => `${w.startLabel}-${w.endLabel}`)).toEqual([
      '8am-9am',
      '12pm-2pm',
      '5pm-10pm',
    ])
  })

  it('treats an all-day busy event as a packed study day', () => {
    const day = availabilityForDate(
      [
        {
          id: 'exam',
          title: 'Campus job shift',
          start: '2026-12-30',
          end: '2026-12-31',
          allDay: true,
          busy: true,
        },
      ],
      '2026-12-30',
      4,
    )
    expect(day.freeHours).toBe(0)
    expect(day.usableHours).toBe(0)
    expect(day.canStudy).toBe(false)
    expect(taskCountForHours(day.usableHours)).toBe(0)
  })

  it('ignores transparent and declined events', () => {
    const transparent = parseGoogleEvent({
      id: 'free-1',
      summary: 'Focus hold',
      start: { dateTime: '2026-12-29T10:00:00' },
      end: { dateTime: '2026-12-29T11:00:00' },
      transparency: 'transparent',
    })
    const declined = parseGoogleEvent({
      id: 'declined-1',
      summary: 'Optional seminar',
      start: { dateTime: '2026-12-29T13:00:00' },
      end: { dateTime: '2026-12-29T14:00:00' },
      attendees: [{ self: true, responseStatus: 'declined' }],
    })
    expect(transparent?.busy).toBe(false)
    expect(declined?.busy).toBe(false)
    const day = availabilityForDate(
      [transparent!, declined!],
      '2026-12-29',
      4,
    )
    expect(day.freeHours).toBe(14)
    expect(day.usableHours).toBe(4)
  })

  it('builds a Gemini prompt that names free windows', () => {
    const availability = buildScheduleAvailability(
      [classEvent],
      ['2026-12-29'],
      3,
    )
    const prompt = availabilityPrompt(availability)
    expect(prompt).toContain('2026-12-29')
    expect(prompt).toContain('Organic chemistry lecture')
    expect(prompt).toContain('plan at most 3h')
  })

  it('prefixes task titles with free-window times', () => {
    const day = availabilityForDate([classEvent], '2026-12-29', 4)
    const titles = assignSlotsToTitles(['CARS passages', 'Anki reviews'], day)
    expect(titles[0]).toMatch(/8am–12pm|8am–9am/)
    expect(titles[0]).toContain('CARS passages')
  })
})
