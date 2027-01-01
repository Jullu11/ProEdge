import { describe, expect, it } from 'vitest'
import {
  assignSlotsToTitles,
  availabilityForDate,
  availabilityPrompt,
  buildScheduleAvailability,
  parseGoogleEvent,
  scheduledStudyHours,
  studyBlocksForDay,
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
    expect(day.freeWindows.map((w) => `${w.startLabel}-${w.endLabel}`)).toEqual(
      ['8am-9am', '12pm-2pm', '5pm-10pm'],
    )
    expect(day.studyWindows.map((w) => `${w.startLabel}-${w.endLabel}`)).toEqual(
      ['8am-9am', '12pm-2pm', '5pm-6pm'],
    )
    expect(scheduledStudyHours(day.studyWindows)).toBe(4)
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
    const day = availabilityForDate([transparent!, declined!], '2026-12-29', 4)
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
    expect(titles[0]).toBe('8am–9am: CARS passages')
    expect(titles[0]).toContain('CARS passages')
  })

  it('caps December 4 and December 11 study windows at the 4-hour daily limit', () => {
    const dec4 = availabilityForDate(
      [
        {
          id: 'ml',
          title: 'ML Team Meeting',
          start: '2026-12-04T12:00:00',
          end: '2026-12-04T13:00:00',
          allDay: false,
          busy: true,
        },
        {
          id: 'showcase',
          title: 'Practicum Showcase',
          start: '2026-12-04T12:00:00',
          end: '2026-12-04T15:00:00',
          allDay: false,
          busy: true,
        },
      ],
      '2026-12-04',
      4,
      9 * 60,
      17 * 60,
    )
    expect(dec4.freeHours).toBe(5)
    expect(dec4.usableHours).toBe(4)
    expect(dec4.freeWindows.map((w) => `${w.startLabel}–${w.endLabel}`)).toEqual([
      '9am–12pm',
      '3pm–5pm',
    ])
    expect(dec4.studyWindows.map((w) => `${w.startLabel}–${w.endLabel}`)).toEqual([
      '9am–12pm',
      '3pm–4pm',
    ])
    expect(scheduledStudyHours(dec4.studyWindows)).toBe(4)
    expect(
      assignSlotsToTitles(
        ['Task A', 'Task B', 'Task C', 'Task D', 'Task E'],
        dec4,
      ),
    ).toEqual([
      '9am–12pm: Task A',
      '3pm–4pm: Task B',
      '3pm–4pm: Task C',
      '3pm–4pm: Task D',
      '3pm–4pm: Task E',
    ])
    const dec4Blocks = studyBlocksForDay(dec4, [
      'Task A',
      'Task B',
      'Task C',
      'Task D',
      'Task E',
    ])
    expect(dec4Blocks).toHaveLength(4)

    const dec11 = availabilityForDate(
      [
        {
          id: 'ml-11',
          title: 'ML Team Meeting',
          start: '2026-12-11T12:00:00',
          end: '2026-12-11T13:00:00',
          allDay: false,
          busy: true,
        },
      ],
      '2026-12-11',
      4,
      9 * 60,
      17 * 60,
    )
    expect(dec11.freeHours).toBe(7)
    expect(dec11.usableHours).toBe(4)
    expect(dec11.freeWindows.map((w) => `${w.startLabel}–${w.endLabel}`)).toEqual([
      '9am–12pm',
      '1pm–5pm',
    ])
    expect(dec11.studyWindows.map((w) => `${w.startLabel}–${w.endLabel}`)).toEqual([
      '9am–12pm',
      '1pm–2pm',
    ])
    expect(scheduledStudyHours(dec11.studyWindows)).toBe(4)
    expect(assignSlotsToTitles(['CARS passages', 'Anki reviews'], dec11)).toEqual([
      '9am–12pm: CARS passages',
      '1pm–2pm: Anki reviews',
    ])
  })

  it('keeps study windows around real morning and overnight busy blocks', () => {
    const day = availabilityForDate(
      [
        {
          id: 'morning-1',
          title: 'Seminar',
          start: '2026-12-30T09:00:00',
          end: '2026-12-30T10:00:00',
          allDay: false,
          busy: true,
        },
        {
          id: 'morning-2',
          title: 'Office hours',
          start: '2026-12-30T10:00:00',
          end: '2026-12-30T11:00:00',
          allDay: false,
          busy: true,
        },
        {
          id: 'overnight',
          title: 'Practice block',
          start: '2026-12-30T12:00:00',
          end: '2026-12-31T01:00:00',
          allDay: false,
          busy: true,
        },
      ],
      '2026-12-30',
      4,
      9 * 60,
      17 * 60,
    )
    expect(day.freeWindows.map((w) => `${w.startLabel}–${w.endLabel}`)).toEqual([
      '11am–12pm',
    ])
    expect(day.usableHours).toBe(1)
    expect(scheduledStudyHours(day.studyWindows)).toBe(1)
    expect(assignSlotsToTitles(['CARS passages'], day)[0]).toBe(
      '11am–12pm: CARS passages',
    )
  })

  it('clips overnight busy labels to the local calendar day', () => {
    const overnight = {
      id: 'overnight',
      title: 'Practice block',
      start: '2026-12-30T12:00:00',
      end: '2026-12-31T01:00:00',
      allDay: false,
      busy: true,
    }
    expect(availabilityForDate([overnight], '2026-12-30', 4).busy[0]).toEqual({
      title: 'Practice block',
      startLabel: '12pm',
      endLabel: '12am',
    })
    expect(availabilityForDate([overnight], '2026-12-31', 4).busy[0]).toEqual({
      title: 'Practice block',
      startLabel: '12am',
      endLabel: '1am',
    })
  })
})
