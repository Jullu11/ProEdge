import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { GoogleCalendarConnectCard } from '../components/GoogleCalendarConnectCard'
import { useGoogleCalendar } from '../context/useGoogleCalendar'
import { useProfile } from '../context/useProfile'
import {
  getSuggestedDailyTasks,
  suggestedTasksAreFromDiagnostic,
  suggestedTasksAreFromQuestionnaire,
} from '../lib/calendarSuggestedTasks'
import {
  assignSlotsToTitles,
  minutesToLabel,
  monthDateRange,
  stripAssignedSlotPrefix,
  studyBlocksForDay,
  taskCountForHours,
} from '../lib/googleCalendarAvailability'
import { insertGoogleStudyBlocks } from '../lib/googleCalendarClient'
import {
  generateCalendarTodosFromProfile,
  mergeGeminiTodosIntoProfile,
} from '../lib/geminiCalendar'
import type { StudyDayTodo } from '../types/profile'

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MAX_TODOS_PER_DAY = 6

function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function startOfGrid(viewYear: number, viewMonth: number): Date {
  const first = new Date(viewYear, viewMonth, 1)
  const start = new Date(first)
  start.setDate(1 - first.getDay())
  return start
}

function buildGrid(
  viewYear: number,
  viewMonth: number,
): { date: Date; inMonth: boolean }[] {
  const start = startOfGrid(viewYear, viewMonth)
  const cells: { date: Date; inMonth: boolean }[] = []
  for (let i = 0; i < 42; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    cells.push({ date: d, inMonth: d.getMonth() === viewMonth })
  }
  return cells
}

function monthTitle(y: number, m: number): string {
  return new Date(y, m, 1).toLocaleString(undefined, {
    month: 'long',
    year: 'numeric',
  })
}

function newId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `t-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  )
}

function longDateLabel(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

export function CalendarPage() {
  const { profile, setProfile } = useProfile()
  const {
    connected,
    loading: calendarLoading,
    refresh,
    availabilityForDates,
  } = useGoogleCalendar()
  const todos = profile.studyDayTodos
  const [searchParams, setSearchParams] = useSearchParams()

  const today = useMemo(() => new Date(), [])
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedIso, setSelectedIso] = useState(() => toISODate(today))
  const [draftTitle, setDraftTitle] = useState('')
  const [scheduleBusy, setScheduleBusy] = useState(false)
  const [scheduleNote, setScheduleNote] = useState<string | null>(null)
  const [monthEventsKey, setMonthEventsKey] = useState<string | null>(null)

  const grid = useMemo(
    () => buildGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  )

  const byDate = useMemo(() => {
    const m = new Map<string, StudyDayTodo[]>()
    for (const t of todos) {
      const list = m.get(t.date) ?? []
      list.push(t)
      m.set(t.date, list)
    }
    return m
  }, [todos])

  const suggestedTasks = useMemo(
    () => getSuggestedDailyTasks(profile),
    [profile],
  )
  const suggestedTitles = useMemo(
    () => suggestedTasks.map((task) => task.title),
    [suggestedTasks],
  )

  const fromDiagnostic = suggestedTasksAreFromDiagnostic(profile)
  const fromQuestionnaire = suggestedTasksAreFromQuestionnaire(profile)

  const monthRange = useMemo(
    () => monthDateRange(viewYear, viewMonth),
    [viewYear, viewMonth],
  )
  const monthKey = `${monthRange.timeMin}|${monthRange.timeMax}`
  const monthEventsReady =
    !calendarLoading && (!connected || monthEventsKey === monthKey)
  const monthAvailability = availabilityForDates(
    monthRange.dates,
    profile.hoursPerDay,
    profile.preferredStudyStartMin,
    profile.preferredStudyEndMin,
  )
  const availabilityByDate = useMemo(() => {
    const map = new Map(
      (monthAvailability?.days ?? []).map((day) => [day.date, day]),
    )
    return map
  }, [monthAvailability])

  useEffect(() => {
    const flag = searchParams.get('google')
    if (!flag) return
    if (flag === 'connected') {
      setScheduleNote(
        'Google Calendar connected. Study tasks will follow your free time.',
      )
    } else if (flag === 'unconfigured') {
      setScheduleNote('Google Calendar is not configured on the API yet.')
    } else if (flag === 'cancelled') {
      setScheduleNote(
        'Google Calendar authorization was cancelled. You can retry or continue without it.',
      )
    } else if (flag === 'error') {
      setScheduleNote('Google Calendar connect did not finish. Try again.')
    }
    const next = new URLSearchParams(searchParams)
    next.delete('google')
    next.delete('reason')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  useEffect(() => {
    if (!connected) {
      setMonthEventsKey(monthKey)
      return
    }
    if (calendarLoading) return
    let cancelled = false
    setMonthEventsKey(null)
    void refresh(monthRange.timeMin, monthRange.timeMax)
      .then(() => {
        if (!cancelled) setMonthEventsKey(monthKey)
      })
      .catch(() => {
        if (!cancelled) {
          setMonthEventsKey(monthKey)
          setScheduleNote('Could not refresh Google Calendar events.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [
    calendarLoading,
    connected,
    monthKey,
    monthRange.timeMax,
    monthRange.timeMin,
    refresh,
  ])

  /** Pre-fill each in-month day with suggested tasks, skipping packed calendar days. */
  useEffect(() => {
    if (calendarLoading || !monthEventsReady) return
    const monthCells = buildGrid(viewYear, viewMonth).filter((c) => c.inMonth)
    const fillSource = suggestedTasksAreFromDiagnostic(profile)
      ? 'diagnostic'
      : 'questionnaire'
    const suggestedBareTitles = new Set(suggestedTasks.map((task) => task.title))

    const todosByDate = new Map<string, StudyDayTodo[]>()
    for (const todo of profile.studyDayTodos) {
      const list = todosByDate.get(todo.date) ?? []
      list.push(todo)
      todosByDate.set(todo.date, list)
    }

    let nextTodos = profile.studyDayTodos
    let changed = false

    const replaceDateTodos = (iso: string, replacements: StudyDayTodo[]) => {
      nextTodos = [
        ...nextTodos.filter((todo) => todo.date !== iso),
        ...replacements,
      ]
      changed = true
    }

    for (const cell of monthCells) {
      const iso = toISODate(cell.date)
      if (
        profile.studyDays.length > 0 &&
        !profile.studyDays.includes(cell.date.getDay())
      ) {
        continue
      }
      const existing = todosByDate.get(iso) ?? []
      const day = availabilityByDate.get(iso)
      const count = connected
        ? taskCountForHours(day?.usableHours ?? 0)
        : suggestedTasks.length
      const autoFilled =
        existing.length > 0 &&
        existing.every(
          (todo) =>
            !todo.completed &&
            (Boolean(todo.fillSource) ||
              suggestedBareTitles.has(stripAssignedSlotPrefix(todo.title))),
        )

      if (existing.length > 0 && !autoFilled) continue

      if (count === 0) {
        if (autoFilled) replaceDateTodos(iso, [])
        continue
      }

      const sourceTasks = suggestedTasks.slice(0, count)
      const titles = assignSlotsToTitles(
        sourceTasks.map((task) => task.title),
        connected ? day : undefined,
      )
      const rebuilt: StudyDayTodo[] = titles.map((title, index) => ({
        id: existing[index]?.id ?? newId(),
        date: iso,
        title,
        completed: false,
        kind: sourceTasks[index]?.kind,
        fillSource,
      }))

      if (existing.length === 0) {
        nextTodos = [...nextTodos, ...rebuilt]
        changed = true
        continue
      }

      const same =
        existing.length === rebuilt.length &&
        existing.every(
          (todo, index) =>
            stripAssignedSlotPrefix(todo.title) ===
              stripAssignedSlotPrefix(rebuilt[index]?.title ?? '') &&
            todo.title === rebuilt[index]?.title,
        )
      if (!same) replaceDateTodos(iso, rebuilt)
    }

    if (!changed) return

    setProfile({
      studyDayTodos: nextTodos,
    })
  }, [
    availabilityByDate,
    calendarLoading,
    connected,
    monthEventsReady,
    profile,
    setProfile,
    suggestedTasks,
    viewMonth,
    viewYear,
  ])

  const selectedTodos = useMemo(
    () => todos.filter((t) => t.date === selectedIso),
    [todos, selectedIso],
  )

  const completedCount = selectedTodos.filter((t) => t.completed).length
  const totalSelected = selectedTodos.length

  const setTodos = (next: StudyDayTodo[]) => {
    setProfile({ studyDayTodos: next })
  }

  const toggleTodo = (id: string) => {
    setTodos(
      todos.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)),
    )
  }

  const removeTodo = (id: string) => {
    setTodos(todos.filter((t) => t.id !== id))
  }

  const addTodo = () => {
    if (!draftTitle.trim() || selectedTodos.length >= MAX_TODOS_PER_DAY) return
    setTodos([
      ...todos,
      {
        id: newId(),
        date: selectedIso,
        title: draftTitle.trim(),
        completed: false,
      },
    ])
    setDraftTitle('')
  }

  const addSuggestedTasks = () => {
    if (selectedTodos.length > 0) return
    const day = availabilityByDate.get(selectedIso)
    const count = connected
      ? taskCountForHours(day?.usableHours ?? 0)
      : suggestedTitles.length
    if (count === 0) return
    const titles = assignSlotsToTitles(
      suggestedTitles.slice(0, count),
      connected ? day : undefined,
    )
    const additions: StudyDayTodo[] = titles.map((title, index) => ({
      id: newId(),
      date: selectedIso,
      title,
      completed: false,
      kind: suggestedTasks[index]?.kind,
    }))
    setTodos([...todos, ...additions])
  }

  const generateMonthSchedule = async () => {
    setScheduleBusy(true)
    setScheduleNote(null)
    try {
      if (connected) {
        await refresh(monthRange.timeMin, monthRange.timeMax)
      }
      const availability = availabilityForDates(
        monthRange.dates,
        profile.hoursPerDay,
        profile.preferredStudyStartMin,
        profile.preferredStudyEndMin,
      )
      const generated = await generateCalendarTodosFromProfile(profile, {
        viewYear,
        viewMonth,
        availability,
      })
      setProfile({
        studyDayTodos: mergeGeminiTodosIntoProfile(
          profile.studyDayTodos,
          generated,
        ),
      })
      setScheduleNote(
        connected
          ? 'Rebuilt this month around your Google Calendar free windows.'
          : 'Rebuilt this month from your questionnaire and diagnostic.',
      )
    } catch (err) {
      setScheduleNote(
        err instanceof Error
          ? err.message
          : 'Could not generate the study schedule.',
      )
    } finally {
      setScheduleBusy(false)
    }
  }

  const addSelectedDayToGoogle = async () => {
    const day = availabilityByDate.get(selectedIso)
    if (!connected || !day) return
    setScheduleBusy(true)
    setScheduleNote(null)
    try {
      const blocks = studyBlocksForDay(
        day,
        selectedTodos.map((todo) => todo.title),
      )
      const created = await insertGoogleStudyBlocks(blocks)
      setScheduleNote(
        created > 0
          ? `Added ${created} study block${created === 1 ? '' : 's'} to Google Calendar.`
          : 'No open window was long enough for a study block.',
      )
    } catch (err) {
      setScheduleNote(
        err instanceof Error ? err.message : 'Could not add study blocks.',
      )
    } finally {
      setScheduleBusy(false)
    }
  }

  const goPrev = () => {
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear((y) => y - 1)
    } else setViewMonth((m) => m - 1)
  }

  const goNext = () => {
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear((y) => y + 1)
    } else setViewMonth((m) => m + 1)
  }

  const goToday = () => {
    setViewYear(today.getFullYear())
    setViewMonth(today.getMonth())
    setSelectedIso(toISODate(today))
  }

  return (
    <AppShell active="calendar">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight pe-heading sm:text-4xl">
          Study calendar
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed pe-muted sm:text-base">
          Connect Google Calendar so ProEdge can see classes, work, and other
          commitments, then place study tasks in the open windows. Check items
          off as you go.
        </p>

        <div className="mt-6">
          <GoogleCalendarConnectCard
            hoursPerDay={profile.hoursPerDay}
            returnTo="/calendar"
            windowStart={profile.preferredStudyStartMin}
            windowEnd={profile.preferredStudyEndMin}
          />
        </div>
        {scheduleNote ? (
          <p className="mt-4 rounded-xl bg-[var(--pe-success-bg)] px-4 py-3 text-sm pe-heading">
            {scheduleNote}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void generateMonthSchedule()}
            disabled={scheduleBusy}
            className="pe-btn pe-btn-primary calendar-primary-btn rounded-full px-5 py-2.5 text-sm shadow-sm"
          >
            {scheduleBusy
              ? 'Updating schedule…'
              : 'Build schedule for this month'}
          </button>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_minmax(280px,380px)] lg:items-start">
          <div className="overflow-hidden rounded-2xl pe-card">
            <div className="flex items-center justify-between border-b border-[var(--pe-card-border)] px-4 py-3 sm:px-5">
              <h2 className="text-base font-bold pe-heading sm:text-lg">
                {monthTitle(viewYear, viewMonth)}
              </h2>
              <div className="flex items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={goPrev}
                  className="onboarding-nav-back rounded-lg px-2 py-1.5 text-sm font-medium pe-text hover:bg-[var(--pe-hover-bg)]"
                  aria-label="Previous month"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="rounded-lg border border-[var(--pe-card-border)] bg-[var(--pe-card-bg-solid)] px-3 py-1.5 text-xs font-semibold pe-text shadow-sm hover:bg-[var(--pe-hover-bg)] sm:text-sm"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  className="onboarding-nav-back rounded-lg px-2 py-1.5 text-sm font-medium pe-text hover:bg-[var(--pe-hover-bg)]"
                  aria-label="Next month"
                >
                  ›
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-[var(--pe-card-border)] bg-[var(--pe-card-bg)]">
              {WEEK.map((d) => (
                <div
                  key={d}
                  className="py-2 text-center text-[11px] font-medium pe-subtle sm:text-xs"
                >
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 bg-[var(--pe-card-bg)]">
              {grid.map(({ date, inMonth }) => {
                const iso = toISODate(date)
                const dayTodos = byDate.get(iso) ?? []
                const isToday = isSameDay(date, today)
                const selected = iso === selectedIso
                const done = dayTodos.filter((t) => t.completed).length
                const total = dayTodos.length
                const dayBusy = availabilityByDate.get(iso)?.busy ?? []

                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => setSelectedIso(iso)}
                    className={`flex min-h-[4.5rem] flex-col border-b border-r border-[var(--pe-card-border)] p-1.5 text-left transition sm:min-h-[5.25rem] ${
                      selected
                        ? 'bg-[var(--pe-card-bg)] ring-1 ring-inset ring-[#5f7f6a]/35'
                        : 'hover:bg-[var(--pe-card-bg)]'
                    } ${!inMonth ? 'bg-[var(--pe-panel-bg)]' : ''}`}
                  >
                    <span
                      className={`mb-1 flex h-6 w-6 shrink-0 items-center justify-center self-end text-[11px] font-medium sm:h-7 sm:w-7 sm:text-xs ${
                        isToday
                          ? 'rounded-full bg-[#c62828] text-white'
                          : inMonth
                            ? 'pe-heading'
                            : 'pe-subtle'
                      }`}
                    >
                      {date.getDate()}
                    </span>
                    {dayBusy.length > 0 ? (
                      <span
                        title={dayBusy.map((b) => b.title).join(', ')}
                        className="mb-0.5 truncate rounded-md bg-[var(--pe-warning-bg)] px-1 py-0.5 text-[8px] font-medium text-[var(--pe-warning-fg)] sm:text-[9px]"
                      >
                        {dayBusy[0]?.title}
                        {dayBusy.length > 1 ? ` +${dayBusy.length - 1}` : ''}
                      </span>
                    ) : null}
                    {total > 0 ? (
                      <div className="mt-auto flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden">
                        <div className="flex min-h-0 flex-1 flex-col gap-0.5">
                          {dayTodos.slice(0, 2).map((t) => (
                            <span
                              key={t.id}
                              title={t.title}
                              className={`truncate rounded-md px-1 py-0.5 pl-1 text-[8px] font-medium leading-tight sm:text-[9px] ${
                                t.completed
                                  ? 'bg-[var(--pe-chip-bg)] pe-heading line-through decoration-[var(--pe-accent)]/60'
                                  : 'bg-[var(--pe-panel-bg)] pe-text'
                              }`}
                            >
                              {t.title}
                            </span>
                          ))}
                          {total > 2 ? (
                            <span className="text-[8px] pe-subtle sm:text-[9px]">
                              +{total - 2} more
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[10px] font-medium pe-accent sm:text-[11px]">
                          {done}/{total} done
                        </span>
                        <div className="h-1 overflow-hidden rounded-full bg-[var(--pe-border)]">
                          <div
                            className="h-full rounded-full bg-[#5f7f6a] transition-[width]"
                            style={{
                              width: `${total ? (done / total) * 100 : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <span className="mt-auto text-[9px] pe-subtle sm:text-[10px]">
                        Tap to plan
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <aside className="rounded-2xl pe-card p-5 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] pe-subtle">
              Day detail
            </p>
            <h3 className="onboarding-serif mt-2 text-xl font-semibold pe-heading">
              {longDateLabel(selectedIso)}
            </h3>
            {connected && availabilityByDate.get(selectedIso) ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm pe-accent">
                  {availabilityByDate.get(selectedIso)?.usableHours ?? 0}h
                  usable study time
                </p>
                {(availabilityByDate.get(selectedIso)?.studyWindows.length ?? 0) >
                0 ? (
                  <p className="text-xs pe-subtle">
                    Scheduled study windows:{' '}
                    {availabilityByDate
                      .get(selectedIso)
                      ?.studyWindows.map(
                        (window) =>
                          `${window.startLabel}–${window.endLabel} (${window.hours}h)`,
                      )
                      .join(', ')}
                  </p>
                ) : null}
                {(availabilityByDate.get(selectedIso)?.busy.length ?? 0) > 0 ? (
                  <ul className="space-y-1">
                    {availabilityByDate.get(selectedIso)?.busy.map((block) => (
                      <li
                        key={`${block.title}-${block.startLabel}`}
                        className="rounded-lg bg-[var(--pe-warning-bg)] px-3 py-2 text-xs text-[var(--pe-warning-fg)]"
                      >
                        {block.startLabel === 'all day'
                          ? `${block.title} · all day`
                          : `${block.startLabel}–${block.endLabel} · ${block.title}`}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs pe-subtle">
                    No Google Calendar conflicts in the{' '}
                    {minutesToLabel(profile.preferredStudyStartMin)}–
                    {minutesToLabel(profile.preferredStudyEndMin)} study window.
                  </p>
                )}
              </div>
            ) : null}

            {totalSelected > 0 ? (
              <p className="mt-1 text-sm pe-accent">
                {completedCount} of {totalSelected} complete
              </p>
            ) : (
              <div className="mt-1 space-y-1 text-sm pe-muted">
                <p>No tasks yet — add six suggested tasks or type your own.</p>
                {fromDiagnostic ? (
                  <p className="text-xs pe-subtle">
                    Suggestions use your latest mini-diagnostic (client-side
                    dummy plan until the server is live).
                  </p>
                ) : fromQuestionnaire ? (
                  <p className="text-xs pe-subtle">
                    Suggestions reference sections you marked shaky in the
                    questionnaire (placeholder wording).
                  </p>
                ) : (
                  <p className="text-xs pe-subtle">
                    Generic study-day template — take the diagnostic or finish
                    the questionnaire for tailored suggestions.
                  </p>
                )}
              </div>
            )}

            <ul className="mt-5 space-y-2">
              {selectedTodos.map((t) => (
                <li
                  key={t.id}
                  className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 transition ${
                    t.completed
                      ? 'border-[#cfe5d6] bg-[var(--pe-chip-bg)]'
                      : 'border-[var(--pe-border)] bg-[var(--pe-panel-bg)]'
                  }`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={t.completed}
                    onClick={() => toggleTodo(t.id)}
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      t.completed
                        ? 'border-[#4f705c] bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                        : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] hover:border-[#5f7f6a]/50'
                    }`}
                  >
                    {t.completed ? (
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="3"
                        aria-hidden
                      >
                        <path d="M20 6L9 17l-5-5" />
                      </svg>
                    ) : null}
                  </button>
                  <span
                    className={`min-w-0 flex-1 text-sm leading-snug ${
                      t.completed ? 'pe-muted line-through' : 'pe-heading'
                    }`}
                  >
                    {t.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTodo(t.id)}
                    className="pe-btn pe-btn-destructive shrink-0 rounded-lg px-2 py-1 text-xs"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>

            {selectedTodos.length === 0 ? (
              <button
                type="button"
                onClick={addSuggestedTasks}
                disabled={
                  connected &&
                  (availabilityByDate.get(selectedIso)?.canStudy ?? false) ===
                    false
                }
                className="pe-btn pe-btn-secondary mt-5 w-full rounded-xl py-3 text-sm"
              >
                {connected &&
                (availabilityByDate.get(selectedIso)?.canStudy ?? false) ===
                  false
                  ? 'This day is packed — no study block'
                  : fromDiagnostic
                    ? 'Add suggested tasks from diagnostic'
                    : fromQuestionnaire
                      ? 'Add suggested tasks from questionnaire'
                      : 'Add sample study day'}
              </button>
            ) : null}

            {connected && selectedTodos.length > 0 ? (
              <button
                type="button"
                onClick={() => void addSelectedDayToGoogle()}
                disabled={scheduleBusy}
                className="pe-btn pe-btn-secondary mt-3 w-full rounded-xl py-3 text-sm"
              >
                Add today’s study blocks to Google Calendar
              </button>
            ) : null}

            <div className="mt-5 border-t border-[var(--pe-border)] pt-5">
              <label htmlFor="cal-new-todo" className="sr-only">
                New task
              </label>
              <input
                id="cal-new-todo"
                className="onboarding-input mb-3"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Add a task…"
                disabled={selectedTodos.length >= MAX_TODOS_PER_DAY}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addTodo()
                  }
                }}
              />
              <button
                type="button"
                onClick={addTodo}
                disabled={
                  !draftTitle.trim() ||
                  selectedTodos.length >= MAX_TODOS_PER_DAY
                }
                className="pe-btn pe-btn-primary onboarding-nav-next w-full rounded-full py-2.5 text-sm shadow-sm"
              >
                Add task ({selectedTodos.length}/{MAX_TODOS_PER_DAY})
              </button>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  )
}
