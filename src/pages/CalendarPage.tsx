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
  monthDateRange,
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
  const { connected, loading: calendarLoading, refresh, availabilityForDates } =
    useGoogleCalendar()
  const todos = profile.studyDayTodos
  const [searchParams, setSearchParams] = useSearchParams()

  const today = useMemo(() => new Date(), [])
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedIso, setSelectedIso] = useState(() => toISODate(today))
  const [draftTitle, setDraftTitle] = useState('')
  const [scheduleBusy, setScheduleBusy] = useState(false)
  const [scheduleNote, setScheduleNote] = useState<string | null>(null)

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
  const monthAvailability = availabilityForDates(
    monthRange.dates,
    profile.hoursPerDay,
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
      setScheduleNote('Google Calendar connected. Study tasks will follow your free time.')
    } else if (flag === 'unconfigured') {
      setScheduleNote('Google Calendar is not configured on the API yet.')
    } else if (flag === 'error') {
      setScheduleNote('Google Calendar connect did not finish. Try again.')
    }
    const next = new URLSearchParams(searchParams)
    next.delete('google')
    next.delete('reason')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  useEffect(() => {
    if (!connected) return
    void refresh(monthRange.timeMin, monthRange.timeMax).catch(() => {
      setScheduleNote('Could not refresh Google Calendar events.')
    })
  }, [connected, monthRange.timeMax, monthRange.timeMin, refresh])

  /** Pre-fill each in-month day with suggested tasks, skipping packed calendar days. */
  useEffect(() => {
    if (connected && calendarLoading) return
    const monthDates = buildGrid(viewYear, viewMonth)
      .filter((c) => c.inMonth)
      .map((c) => toISODate(c.date))

    const hasTasksFor = new Set<string>()
    for (const t of profile.studyDayTodos) {
      hasTasksFor.add(t.date)
    }

    const additions: StudyDayTodo[] = []
    for (const iso of monthDates) {
      if (hasTasksFor.has(iso)) continue
      const day = availabilityByDate.get(iso)
      const count = connected
        ? taskCountForHours(day?.usableHours ?? 0)
        : suggestedTasks.length
      if (count === 0) continue
      const titles = assignSlotsToTitles(
        suggestedTasks.slice(0, count).map((task) => task.title),
        connected ? day : undefined,
      )
      titles.forEach((title, index) => {
        additions.push({
          id: newId(),
          date: iso,
          title,
          completed: false,
          kind: suggestedTasks[index]?.kind,
        })
      })
    }

    if (additions.length === 0) return

    setProfile({
      studyDayTodos: [...profile.studyDayTodos, ...additions],
    })
  }, [
    availabilityByDate,
    calendarLoading,
    connected,
    profile.studyDayTodos,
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
      todos.map((t) =>
        t.id === id ? { ...t, completed: !t.completed } : t,
      ),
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
        err instanceof Error ? err.message : 'Could not generate the study schedule.',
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
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight text-[#2c2825] sm:text-4xl">
          Study calendar
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#7a6e66] sm:text-base">
          Connect Google Calendar so ProEdge can see classes, work, and other
          commitments, then place study tasks in the open windows. Check items
          off as you go.
        </p>

        <div className="mt-6">
          <GoogleCalendarConnectCard hoursPerDay={profile.hoursPerDay} />
        </div>
        {scheduleNote ? (
          <p className="mt-4 rounded-xl bg-[#f0f6f2] px-4 py-3 text-sm text-[#2d4a32]">
            {scheduleNote}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void generateMonthSchedule()}
            disabled={scheduleBusy}
            className="calendar-primary-btn rounded-full px-5 py-2.5 text-sm font-semibold shadow-sm transition disabled:opacity-50"
          >
            {scheduleBusy ? 'Updating schedule…' : 'Build schedule for this month'}
          </button>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_minmax(280px,380px)] lg:items-start">
          <div className="overflow-hidden rounded-2xl border border-white/40 bg-white/25 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl">
            <div className="flex items-center justify-between border-b border-white/40 px-4 py-3 sm:px-5">
              <h2 className="text-base font-bold text-[#1a1a1a] sm:text-lg">
                {monthTitle(viewYear, viewMonth)}
              </h2>
              <div className="flex items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={goPrev}
                  className="onboarding-nav-back rounded-lg px-2 py-1.5 text-sm font-medium text-[#3d3835] hover:bg-white/40"
                  aria-label="Previous month"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="rounded-lg border border-white/50 bg-white/70 px-3 py-1.5 text-xs font-semibold text-[#3d3835] shadow-sm hover:bg-white sm:text-sm"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  className="onboarding-nav-back rounded-lg px-2 py-1.5 text-sm font-medium text-[#3d3835] hover:bg-white/40"
                  aria-label="Next month"
                >
                  ›
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-white/40 bg-white/20">
              {WEEK.map((d) => (
                <div
                  key={d}
                  className="py-2 text-center text-[11px] font-medium text-[#8a8580] sm:text-xs"
                >
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 bg-white/10">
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
                    className={`flex min-h-[4.5rem] flex-col border-b border-r border-white/30 p-1.5 text-left transition sm:min-h-[5.25rem] ${
                      selected
                        ? 'bg-white/55 ring-1 ring-inset ring-[#5f7f6a]/35'
                        : 'hover:bg-white/35'
                    } ${!inMonth ? 'bg-white/5' : ''}`}
                  >
                    <span
                      className={`mb-1 flex h-6 w-6 shrink-0 items-center justify-center self-end text-[11px] font-medium sm:h-7 sm:w-7 sm:text-xs ${
                        isToday
                          ? 'rounded-full bg-[#e53935] text-white'
                          : inMonth
                            ? 'text-[#1a1a1a]'
                            : 'text-[#b5aea5]'
                      }`}
                    >
                      {date.getDate()}
                    </span>
                    {dayBusy.length > 0 ? (
                      <span
                        title={dayBusy.map((b) => b.title).join(', ')}
                        className="mb-0.5 truncate rounded-md bg-[#fde8d8] px-1 py-0.5 text-[8px] font-medium text-[#9a3412] sm:text-[9px]"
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
                                  ? 'bg-[#cfe5d6] text-[#1e3d2a] line-through decoration-[#5f7f6a]/60'
                                  : 'bg-[#ede9fe] text-[#5b21b6]'
                              }`}
                            >
                              {t.title}
                            </span>
                          ))}
                          {total > 2 ? (
                            <span className="text-[8px] text-[#8a8580] sm:text-[9px]">
                              +{total - 2} more
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[10px] font-medium text-[#5f7f6a] sm:text-[11px]">
                          {done}/{total} done
                        </span>
                        <div className="h-1 overflow-hidden rounded-full bg-[#e8dfd4]">
                          <div
                            className="h-full rounded-full bg-[#5f7f6a] transition-[width]"
                            style={{
                              width: `${total ? (done / total) * 100 : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : (
                      <span className="mt-auto text-[9px] text-[#c4bbb2] sm:text-[10px]">
                        Tap to plan
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <aside className="rounded-2xl border border-white/40 bg-white/25 p-5 shadow-[0_8px_32px_rgba(31,38,135,0.15)] backdrop-blur-xl sm:p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9a8b7e]">
              Day detail
            </p>
            <h3 className="onboarding-serif mt-2 text-xl font-semibold text-[#2c2825]">
              {longDateLabel(selectedIso)}
            </h3>
            {connected && availabilityByDate.get(selectedIso) ? (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-[#5f7f6a]">
                  {availabilityByDate.get(selectedIso)?.usableHours ?? 0}h usable
                  study time
                </p>
                {(availabilityByDate.get(selectedIso)?.busy.length ?? 0) > 0 ? (
                  <ul className="space-y-1">
                    {availabilityByDate.get(selectedIso)?.busy.map((block) => (
                      <li
                        key={`${block.title}-${block.startLabel}`}
                        className="rounded-lg bg-[#fff4ec] px-3 py-2 text-xs text-[#9a3412]"
                      >
                        {block.startLabel === 'all day'
                          ? `${block.title} · all day`
                          : `${block.startLabel}–${block.endLabel} · ${block.title}`}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[#9a8b7e]">
                    No Google Calendar conflicts in the 8am–10pm study window.
                  </p>
                )}
              </div>
            ) : null}

            {totalSelected > 0 ? (
              <p className="mt-1 text-sm text-[#5f7f6a]">
                {completedCount} of {totalSelected} complete
              </p>
            ) : (
              <div className="mt-1 space-y-1 text-sm text-[#7a6e66]">
                <p>
                  No tasks yet — add six suggested tasks or type your own.
                </p>
                {fromDiagnostic ? (
                  <p className="text-xs text-[#9a8b7e]">
                    Suggestions use your latest mini-diagnostic (client-side
                    dummy plan until the server is live).
                  </p>
                ) : fromQuestionnaire ? (
                  <p className="text-xs text-[#9a8b7e]">
                    Suggestions reference sections you marked shaky in the
                    questionnaire (placeholder wording).
                  </p>
                ) : (
                  <p className="text-xs text-[#9a8b7e]">
                    Generic study-day template — take the diagnostic or finish the
                    questionnaire for tailored suggestions.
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
                      ? 'border-[#cfe5d6] bg-[#f4faf6]'
                      : 'border-[#ebe5dc] bg-[#faf9f7]'
                  }`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={t.completed}
                    onClick={() => toggleTodo(t.id)}
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                      t.completed
                        ? 'border-[#5f7f6a] bg-[#5f7f6a] text-white'
                        : 'border-[#c9bfb4] bg-white hover:border-[#5f7f6a]/50'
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
                      t.completed
                        ? 'text-[#6b7f6f] line-through'
                        : 'text-[#2c2825]'
                    }`}
                  >
                    {t.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTodo(t.id)}
                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-[#9a8b7e] hover:bg-[#f5f0eb] hover:text-[#b45309]"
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
                className="mt-5 w-full rounded-xl border border-[#5f7f6a]/40 bg-[#f0f6f2] py-3 text-sm font-semibold text-[#2d4a32] transition hover:bg-[#e4efe6] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {connected &&
                (availabilityByDate.get(selectedIso)?.canStudy ?? false) === false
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
                className="mt-3 w-full rounded-xl border border-[#c5d9f5] bg-[#eef4fc] py-3 text-sm font-semibold text-[#1e3a5f] transition hover:bg-[#e2ebf9] disabled:opacity-50"
              >
                Add today’s study blocks to Google Calendar
              </button>
            ) : null}

            <div className="mt-5 border-t border-[#ebe5dc] pt-5">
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
                className="onboarding-nav-next w-full rounded-full bg-[#5f7f6a] py-2.5 text-sm font-semibold shadow-sm transition hover:bg-[#536b5d] disabled:cursor-not-allowed disabled:opacity-40"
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
