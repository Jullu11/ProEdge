import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { STUDY_STATUS_LABELS } from '../types/profile'
import { useProfile } from '../context/useProfile'
import { useAuth } from '../context/useAuth'
import {
  fetchActivePlan,
  generatePlan,
  isBackendApiEnabled,
  type GeneratedPlan,
  type PlanPhase,
  type PlanWeek,
} from '../lib/api'
import {
  generateStudyPlanWithGemini,
  isGeminiStudyPlanAvailable,
} from '../lib/geminiStudyPlan'
import { GoogleCalendarConnectCard } from '../components/GoogleCalendarConnectCard'
import { useGoogleCalendar } from '../context/useGoogleCalendar'
import { upcomingDates } from '../lib/googleCalendarAvailability'
import {
  googleOAuthMessage,
  stripGoogleOAuthParams,
} from '../lib/googleOAuthReturn'
import { formatBaselineScore } from '../types/profile'

function daysUntilExam(examDateIso: string): number | null {
  if (!examDateIso) return null
  const exam = new Date(`${examDateIso}T12:00:00`)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = Math.ceil((exam.getTime() - today.getTime()) / 86_400_000)
  return diff
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-[#ebe3da] py-3.5 last:border-0">
      <span className="text-sm pe-muted">{label}</span>
      <span className="onboarding-serif text-right text-base font-semibold pe-heading">
        {value}
      </span>
    </div>
  )
}

function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-7">
      {title ? (
        <h2 className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] pe-subtle">
          {title}
        </h2>
      ) : null}
      {children}
    </section>
  )
}

function PhaseCard({ phase }: { phase: PlanPhase }) {
  return (
    <div className="rounded-xl pe-card p-4 backdrop-blur-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold pe-heading">{phase.name}</span>
        <span className="text-xs pe-subtle">{phase.weeks}</span>
      </div>
      <p className="mt-1 text-sm font-medium pe-accent">{phase.focus}</p>
      {phase.description ? (
        <p className="mt-1 text-xs leading-relaxed pe-muted">
          {phase.description}
        </p>
      ) : null}
    </div>
  )
}

function WeekCard({ week }: { week: PlanWeek }) {
  return (
    <div className="rounded-xl pe-card p-4 backdrop-blur-lg">
      <p className="text-xs font-bold uppercase tracking-wide pe-subtle">
        Week {week.week}
        {week.theme ? ` · ${week.theme}` : ''}
      </p>
      {week.days && week.days.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {week.days.slice(0, 4).map((day, i) => (
            <li key={i} className="text-sm">
              <span className="font-medium pe-text">{day.day}:</span>{' '}
              <span className="pe-text">{day.tasks.join(', ')}</span>
            </li>
          ))}
          {week.days.length > 4 ? (
            <li className="text-xs pe-subtle">
              +{week.days.length - 4} more days…
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  )
}

export function StudyPlanPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { profile } = useProfile()
  const { connected, availabilityForDates, refresh } = useGoogleCalendar()
  const [searchParams, setSearchParams] = useSearchParams()
  const [oauthNote, setOauthNote] = useState<string | null>(null)
  const {
    targetScore,
    baselineScore,
    examDate,
    hoursPerDay,
    studyDays,
    studyStatus,
    fullTimeStudying,
    weakSections,
  } = profile

  const [aiPlan, setAiPlan] = useState<GeneratedPlan | null>(null)
  const [planLoading, setPlanLoading] = useState(false)
  const [planError, setPlanError] = useState<string | null>(null)
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)

  // On mount: check if a saved plan exists
  useEffect(() => {
    setAiPlan(null)
    setGeneratedAt(null)
    fetchActivePlan()
      .then((saved) => {
        if (saved) {
          setAiPlan(saved.plan)
          setGeneratedAt(saved.generatedAt)
        }
      })
      .catch(() => {
        // Backend unavailable — no plan shown, user can generate one
      })
  }, [user?.email])

  useEffect(() => {
    const flag = searchParams.get('google')
    if (!flag) return
    setOauthNote(googleOAuthMessage(flag, searchParams.get('reason')))
    if (flag === 'connected') {
      const start = new Date()
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(start.getDate() + 42)
      void refresh(start.toISOString(), end.toISOString()).catch(() => undefined)
    }
    setSearchParams(stripGoogleOAuthParams(searchParams), { replace: true })
  }, [refresh, searchParams, setSearchParams])

  const handleGeneratePlan = async () => {
    setPlanLoading(true)
    setPlanError(null)
    try {
      if (connected) {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        const end = new Date(start)
        end.setDate(start.getDate() + 42)
        await refresh(start.toISOString(), end.toISOString())
      }
      const availability = availabilityForDates(
        upcomingDates(42),
        hoursPerDay,
        profile.preferredStudyStartMin,
        profile.preferredStudyEndMin,
      )
      let plan: GeneratedPlan
      if (isBackendApiEnabled()) {
        plan = await generatePlan(availability)
      } else if (isGeminiStudyPlanAvailable()) {
        plan = await generateStudyPlanWithGemini(profile, availability)
      } else {
        throw new Error(
          'Start the API or add VITE_GEMINI_API_KEY to generate a study plan.',
        )
      }
      setAiPlan(plan)
      setGeneratedAt(new Date().toISOString())
    } catch (err) {
      setPlanError(
        err instanceof Error
          ? err.message
          : 'Failed to generate plan. Please try again.',
      )
    } finally {
      setPlanLoading(false)
    }
  }

  const daysLeft = daysUntilExam(examDate)
  const weeksLeft =
    daysLeft !== null && daysLeft > 0
      ? Math.max(1, Math.round(daysLeft / 7))
      : null

  const studyDaysPerWeek = studyDays.length
  const weeklyHours = hoursPerDay * studyDaysPerWeek

  const contextLabel =
    studyStatus && studyStatus in STUDY_STATUS_LABELS
      ? `${STUDY_STATUS_LABELS[studyStatus as keyof typeof STUDY_STATUS_LABELS]} · ${fullTimeStudying ? 'full-time focus' : 'lighter load'}`
      : '—'

  const weak = weakSections.length
  const share = weak > 0 ? Math.round(100 / weak) : 0

  const phases = aiPlan?.phases ?? []
  const weeks = aiPlan?.weeklySchedule ?? []
  const tips = aiPlan?.tips ?? []

  return (
    <AppShell active="study-plan" className="pb-32 sm:pb-28">
      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-6 sm:py-10 lg:px-8">
        <h1 className="onboarding-serif text-3xl font-semibold tracking-tight pe-heading sm:text-[2rem]">
          Your study plan
        </h1>
        <p className="mt-2 text-sm leading-relaxed pe-muted">
          From your questionnaire: goals, schedule, and sections you want to
          shore up.
          {connected
            ? ' Google Calendar is connected, so weekly tasks stay inside your free windows.'
            : ' Connect Google Calendar so the plan follows classes, work, and other commitments.'}
        </p>

        <div className="mt-8 space-y-5">
          {oauthNote ? (
            <p className="rounded-xl bg-[var(--pe-panel-bg)] px-4 py-3 text-sm pe-text">
              {oauthNote}
            </p>
          ) : null}
          <GoogleCalendarConnectCard
            hoursPerDay={hoursPerDay}
            returnTo="/study-plan"
            windowStart={profile.preferredStudyStartMin}
            windowEnd={profile.preferredStudyEndMin}
          />

          <Panel title="Snapshot">
            <div className="mt-1">
              <Row label="Target score" value={String(targetScore)} />
              <Row
                label="Baseline / last FL"
                value={formatBaselineScore(baselineScore, profile.baselineUnknown)}
              />
              <Row label="Exam date" value={examDate || '—'} />
              <Row
                label="Days until exam"
                value={daysLeft !== null ? String(daysLeft) : '—'}
              />
              <Row label="Study hours / day" value={`${hoursPerDay} hr`} />
              <Row
                label="Rough weekly capacity"
                value={`~${weeklyHours} hr (${studyDaysPerWeek} study day${studyDaysPerWeek === 1 ? '' : 's'} / wk)`}
              />
              <Row label="Context" value={contextLabel} />
            </div>
          </Panel>

          <Panel title="Topics to prioritize">
            <p className="mt-2 text-sm leading-relaxed pe-muted">
              Aim more content time at the sections you marked as shaky.
            </p>
            {weakSections.length === 0 ? (
              <p className="mt-4 text-sm pe-subtle">
                {profile.weakSectionsUnknown
                  ? 'Weak sections unknown until a diagnostic.'
                  : 'No weak sections selected.'}
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {weakSections.map((s) => (
                  <li
                    key={s}
                    className="flex items-baseline justify-between gap-4 text-sm"
                  >
                    <span className="font-medium pe-text">{s}</span>
                    <span className="pe-accent">~{share}% of section time</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* AI Plan section */}
          <Panel title="AI-generated plan">
            {aiPlan ? (
              <div className="mt-2 space-y-4">
                {generatedAt ? (
                  <p className="text-xs pe-subtle">
                    Generated {new Date(generatedAt).toLocaleDateString()}
                  </p>
                ) : null}

                {aiPlan.overview ? (
                  <p className="text-sm leading-relaxed pe-text">
                    {aiPlan.overview}
                  </p>
                ) : null}

                {phases.length > 0 ? (
                  <div>
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide pe-subtle">
                      Study phases
                    </p>
                    <div className="space-y-3">
                      {phases.map((phase, i) => (
                        <PhaseCard key={i} phase={phase} />
                      ))}
                    </div>
                  </div>
                ) : null}

                {weeks.length > 0 ? (
                  <div>
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide pe-subtle">
                      Weekly schedule (first {Math.min(weeks.length, 4)} weeks)
                    </p>
                    <div className="space-y-3">
                      {weeks.slice(0, 4).map((week, i) => (
                        <WeekCard key={i} week={week} />
                      ))}
                      {weeks.length > 4 ? (
                        <p className="text-xs pe-subtle">
                          +{weeks.length - 4} more weeks in your full plan.
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {tips.length > 0 ? (
                  <div>
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide pe-subtle">
                      Tips
                    </p>
                    <ul className="space-y-2">
                      {tips.map((tip, i) => (
                        <li key={i} className="flex gap-2 text-sm pe-text">
                          <span className="mt-0.5 pe-accent">•</span>
                          {tip}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={handleGeneratePlan}
                  disabled={planLoading}
                  className="pe-btn pe-btn-secondary mt-2 w-full rounded-full px-5 py-2.5 text-sm"
                >
                  {planLoading ? 'Regenerating…' : 'Regenerate plan'}
                </button>
              </div>
            ) : (
              <div className="mt-4">
                <p className="text-sm leading-relaxed pe-muted">
                  Let Gemini AI build a personalised week-by-week study plan
                  from your hours, exam date, weak sections, resources, and
                  Google Calendar free time when connected.
                </p>
                {planError ? (
                  <p className="mt-3 rounded-xl bg-[var(--pe-error-bg)] px-4 py-3 text-sm text-[var(--pe-error-fg)]">
                    {planError}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={handleGeneratePlan}
                  disabled={planLoading}
                  className="pe-btn pe-btn-primary mt-4 w-full rounded-full px-6 py-3 text-sm shadow-sm"
                >
                  {planLoading
                    ? 'Generating your plan…'
                    : 'Generate AI study plan'}
                </button>
                {planLoading ? (
                  <p className="mt-2 text-center text-xs pe-subtle">
                    This takes about 10–15 seconds — Gemini is mapping your full
                    schedule.
                  </p>
                ) : null}
              </div>
            )}
          </Panel>
        </div>

        {weeksLeft !== null ? (
          <p className="mx-auto mt-8 max-w-md text-center text-sm leading-relaxed pe-muted">
            About {weeksLeft} week{weeksLeft === 1 ? '' : 's'} until test day —
            steady weekly hours beat last-minute cramming.
          </p>
        ) : null}

        <div className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
          <button
            type="button"
            onClick={() => navigate('/diagnostics/test')}
            className="pe-btn pe-btn-secondary w-full rounded-full px-6 py-3 text-sm shadow-sm sm:min-w-[10rem] sm:flex-1"
          >
            Take diagnostic
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="pe-btn pe-btn-secondary w-full rounded-full px-6 py-3 text-sm shadow-sm sm:min-w-[10rem] sm:flex-1"
          >
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => navigate('/calendar')}
            className="pe-btn pe-btn-secondary w-full rounded-full px-6 py-3 text-sm shadow-sm sm:min-w-[10rem] sm:flex-1"
          >
            Calendar
          </button>
          <button
            type="button"
            onClick={() => navigate('/analytics')}
            className="pe-btn pe-btn-secondary w-full rounded-full px-6 py-3 text-sm shadow-sm sm:min-w-[10rem] sm:flex-1"
          >
            AI analytics
          </button>
        </div>
      </div>
    </AppShell>
  )
}
