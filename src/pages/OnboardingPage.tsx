import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { GoogleCalendarConnectCard } from '../components/GoogleCalendarConnectCard'
import { OnboardingSideStepper } from '../components/OnboardingSideStepper'
import { ThemeToggle } from '../components/ThemeToggle'
import { useAuth } from '../context/useAuth'
import { useGoogleCalendar } from '../context/useGoogleCalendar'
import { useProfile } from '../context/useProfile'
import { completeOnboarding, isBackendApiEnabled } from '../lib/api'
import {
  fetchRemoteOnboardingDraft,
  lockCompletedOnboardingDrafts,
  newerDraft,
  readLocalOnboardingDraft,
  saveRemoteOnboardingDraft,
  shouldAcceptRemoteSave,
  unlockOnboardingDrafts,
  writeLocalOnboardingDraft,
  clearLocalOnboardingDraft,
  type DraftSaveStatus,
  type OnboardingDraft,
} from '../lib/onboardingDraft'
import {
  firstIssueMessage,
  validateOnboardingAll,
  validateOnboardingStep,
} from '../lib/onboardingValidation'
import {
  googleOAuthMessage,
  stripGoogleOAuthParams,
} from '../lib/googleOAuthReturn'
import { setPendingDiagnosticPdf } from '../lib/pendingDiagnosticPdf'
import {
  STUDY_STATUS_LABELS,
  formatBaselineScore,
  minutesToTimeInput,
  timeInputToMinutes,
  type AnkiStatus,
  type StudyStatus,
  type UserProfile,
} from '../types/profile'

const STUDY_STATUSES: StudyStatus[] = [
  'full-time-student',
  'part-time-student',
  'gap-year',
  'working-full-time',
]

const RESOURCE_OPTIONS = [
  'Kaplan',
  'Princeton Review',
  'UWorld',
  'Blueprint',
  'Examkrackers',
  'Other',
] as const

const ANKI_OPTIONS = [
  'AnKing',
  'Jacksparrow',
  'Dirty Medicine',
  'Custom',
] as const

const WEAK_OPTIONS = ['Bio/Biochem', 'Chem/Phys', 'CARS', 'Psych/Soc'] as const

const WEEKDAYS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
] as const

const STEP_META = [
  {
    title: 'About You',
    subtitle:
      'We’ll match intensity to your real life — not an idealized version of it.',
  },
  {
    title: 'Your MCAT Goals',
    subtitle:
      'Targets and dates help us keep blocks small and your nervous system in the loop.',
  },
  {
    title: 'Your Availability',
    subtitle:
      'Google Calendar is optional. Weekly study days and preferred hours are enough to start.',
  },
  {
    title: 'Study Resources',
    subtitle:
      'Share what you use today, or skip anything you have not decided yet.',
  },
  {
    title: 'Review & Finish',
    subtitle: 'Check your answers, then save your profile before continuing.',
  },
]

const STEPPER_STEPS = [
  { title: 'About You', description: 'Name, student status, and study commitment.' },
  { title: 'Your MCAT Goals', description: 'Exam date, target score, and baseline.' },
  { title: 'Your Availability', description: 'Calendar, study days, and preferred hours.' },
  { title: 'Study Resources', description: 'Resources, optional Anki, and weak sections.' },
  { title: 'Review & Finish', description: 'Confirm your profile before saving.' },
]

const AUTOSAVE_MS = 700

function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id]
}

function McatScoreTrack({ value }: { value: number }) {
  const pct = Math.min(100, Math.max(0, ((value - 472) / (528 - 472)) * 100))
  return (
    <div
      className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--pe-border)]"
      aria-hidden
    >
      <div
        className="h-full rounded-full bg-[#5f7f6a] transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

function SoftPanel({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={`rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl md:p-7 ${className}`}
    >
      {children}
    </section>
  )
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null
  return (
    <p className="mt-2 text-sm text-[var(--pe-error-fg)]" role="alert">
      {message}
    </p>
  )
}

function ArrowLeftSm({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M15 18l-6-6 6-6" />
    </svg>
  )
}

function ArrowRightSm({ className }: { className?: string }) {
  return (
    <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 18l6-6-6-6" />
    </svg>
  )
}

function draftFromState(step: number, revision: number, payload: UserProfile): OnboardingDraft {
  return {
    currentStep: step,
    revision,
    payload,
    updatedAt: new Date().toISOString(),
  }
}

function DiagnosticsChoiceModal({
  open,
  onChooseTake,
  onChooseImport,
  onChooseSkipStudyPlan,
  importFileError,
}: {
  open: boolean
  onChooseTake: () => void
  onChooseImport: () => void
  onChooseSkipStudyPlan: () => void
  importFileError: string
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center sm:p-6" role="presentation">
      <div className="absolute inset-0 bg-[#2c2825]/35 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="diagnostics-choice-title"
        className="relative z-10 w-full max-w-md rounded-[1.5rem] border border-[var(--pe-card-border)] bg-[var(--pe-panel-bg)] p-6 shadow-[0_24px_64px_-20px_rgba(44,40,37,0.35)] sm:p-7"
      >
        <h2 id="diagnostics-choice-title" className="onboarding-serif text-xl font-semibold tracking-tight pe-heading sm:text-2xl">
          You’re all set
        </h2>
        <p className="mt-2 text-sm leading-relaxed pe-muted">
          Take a diagnostic, upload an existing score report, or continue to your study plan.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <button type="button" onClick={onChooseTake} className="pe-btn pe-btn-primary onboarding-diagnostics-modal-primary w-full rounded-full px-5 py-3 text-sm shadow-sm">
            Take a diagnostic test
          </button>
          <button type="button" onClick={onChooseImport} className="pe-btn pe-btn-secondary w-full rounded-full px-5 py-3 text-sm shadow-sm">
            Upload an existing score report
          </button>
          <button type="button" onClick={onChooseSkipStudyPlan} className="pe-btn pe-btn-secondary w-full rounded-full px-5 py-3 text-sm shadow-sm">
            Continue to study plan
          </button>
          {importFileError ? (
            <p className="mt-2 text-center text-xs text-[var(--pe-error-fg)]" role="alert">
              {importFileError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function OnboardingPage() {
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const email = user?.email?.trim().toLowerCase() ?? null
  const { profile, setProfile } = useProfile()
  const { refresh, connected } = useGoogleCalendar()
  const [searchParams, setSearchParams] = useSearchParams()
  const [step, setStep] = useState(0)
  const [local, setLocal] = useState<UserProfile>(profile)
  const [, setRevision] = useState(1)
  const [saveStatus, setSaveStatus] = useState<DraftSaveStatus>('idle')
  const [showErrors, setShowErrors] = useState(false)
  const [oauthNote, setOauthNote] = useState<string | null>(null)
  const [editingFromReview, setEditingFromReview] = useState(false)
  const [savingFinish, setSavingFinish] = useState(false)
  const [finishError, setFinishError] = useState('')
  const [diagnosticsChoiceOpen, setDiagnosticsChoiceOpen] = useState(false)
  const [finishedThisSession, setFinishedThisSession] = useState(false)
  const [importPdfError, setImportPdfError] = useState('')
  const diagnosticPdfInputRef = useRef<HTMLInputElement>(null)
  const latestRevision = useRef(1)
  const saveTimer = useRef<number | null>(null)
  const hydrated = useRef(false)

  const issues = useMemo(
    () => (step === 4 ? validateOnboardingAll(local) : validateOnboardingStep(step, local)),
    [local, step],
  )
  const issueMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const issue of issues) {
      if (!map.has(issue.field)) map.set(issue.field, issue.message)
    }
    return map
  }, [issues])

  const persistDraft = useCallback(
    async (nextStep: number, nextLocal: UserProfile, nextRevision: number, immediate = false) => {
      if (!email || local.onboardingComplete) return
      const draft = draftFromState(nextStep, nextRevision, nextLocal)
      writeLocalOnboardingDraft(email, draft)
      const run = async () => {
        setSaveStatus('saving')
        try {
          const result = await saveRemoteOnboardingDraft(draft)
          if (!shouldAcceptRemoteSave(nextRevision, latestRevision.current)) return
          if (result.ignored) {
            setSaveStatus('saved')
            return
          }
          setSaveStatus('saved')
        } catch {
          if (shouldAcceptRemoteSave(nextRevision, latestRevision.current)) {
            setSaveStatus('error')
          }
        }
      }
      if (immediate) {
        if (saveTimer.current) window.clearTimeout(saveTimer.current)
        await run()
        return
      }
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      setSaveStatus('saving')
      saveTimer.current = window.setTimeout(() => {
        void run()
      }, AUTOSAVE_MS)
    },
    [email, local.onboardingComplete],
  )

  const bumpAndSave = useCallback(
    (nextLocal: UserProfile, nextStep = step, immediate = false) => {
      const nextRevision = latestRevision.current + 1
      latestRevision.current = nextRevision
      setRevision(nextRevision)
      void persistDraft(nextStep, nextLocal, nextRevision, immediate)
    },
    [persistDraft, step],
  )

  const update = (p: Partial<UserProfile>) => {
    setLocal((prev) => {
      const next = { ...prev, ...p }
      bumpAndSave(next)
      return next
    })
  }

  useEffect(() => {
    if (!email) {
      hydrated.current = false
      return
    }
    let cancelled = false
    unlockOnboardingDrafts()
    const localDraft = readLocalOnboardingDraft(email)
    const apply = (draft: OnboardingDraft | null) => {
      if (cancelled) return
      if (draft?.payload) {
        setLocal((prev) => ({ ...prev, ...draft.payload }))
        setStep(Math.max(0, Math.min(4, draft.currentStep)))
        latestRevision.current = Math.max(1, draft.revision)
        setRevision(latestRevision.current)
      } else if (!hydrated.current) {
        setLocal(profile)
      }
    }
    apply(localDraft)
    void fetchRemoteOnboardingDraft()
      .then((remote) => {
        if (cancelled) return
        apply(newerDraft(readLocalOnboardingDraft(email), remote))
        hydrated.current = true
      })
      .catch(() => {
        if (!cancelled) hydrated.current = true
      })
    return () => {
      cancelled = true
    }
  }, [email])

  useEffect(() => {
    const flag = searchParams.get('google')
    const reason = searchParams.get('reason')
    const stepParam = searchParams.get('step')
    if (!flag && stepParam == null) return
    const message = googleOAuthMessage(flag, reason)
    if (message) setOauthNote(message)
    if (stepParam != null) {
      const parsed = Number(stepParam)
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 4) setStep(parsed)
    } else if (flag) {
      setStep(2)
    }
    if (flag === 'connected') {
      const start = new Date()
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(start.getDate() + 42)
      void refresh(start.toISOString(), end.toISOString()).catch(() => undefined)
    }
    const next = stripGoogleOAuthParams(searchParams)
    next.delete('step')
    setSearchParams(next, { replace: true })
  }, [refresh, searchParams, setSearchParams])

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const flushDraft = async () => {
    await persistDraft(step, local, latestRevision.current, true)
  }

  const goToStep = (next: number, fromReview = editingFromReview) => {
    setShowErrors(false)
    setStep(next)
    bumpAndSave(local, next, true)
    setEditingFromReview(fromReview && next !== 4)
  }

  const goNext = () => {
    const currentIssues = validateOnboardingStep(step, local)
    if (currentIssues.length > 0) {
      setShowErrors(true)
      return
    }
    if (editingFromReview) {
      goToStep(4, false)
      return
    }
    goToStep(Math.min(4, step + 1), false)
  }

  const goBack = () => {
    if (editingFromReview) {
      goToStep(4, false)
      return
    }
    if (step === 0) navigate('/')
    else goToStep(step - 1, false)
  }

  const finishOnboarding = async () => {
    const allIssues = validateOnboardingAll(local)
    if (allIssues.length > 0) {
      setShowErrors(true)
      setFinishError(firstIssueMessage(allIssues))
      return
    }
    if (savingFinish) return
    setSavingFinish(true)
    setFinishError('')
    const synced: UserProfile = {
      ...local,
      baselineScore: local.baselineUnknown ? null : local.baselineScore,
      ankiDecks: local.ankiStatus === 'selected' ? local.ankiDecks : [],
      studyDays: [...local.studyDays].sort((a, b) => a - b),
      onboardingComplete: true,
    }
    try {
      if (isBackendApiEnabled()) {
        await completeOnboarding(synced)
      }
      lockCompletedOnboardingDrafts()
      if (email) clearLocalOnboardingDraft(email)
      setProfile(synced)
      setLocal(synced)
      setFinishedThisSession(true)
      setDiagnosticsChoiceOpen(true)
    } catch (err) {
      setFinishError(
        err instanceof Error ? err.message : 'Could not save your profile. Try again.',
      )
    } finally {
      setSavingFinish(false)
    }
  }

  const openDiagnosticPdfPicker = () => {
    setImportPdfError('')
    const el = diagnosticPdfInputRef.current
    if (el) el.value = ''
    el?.click()
  }

  const onDiagnosticPdfSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      setImportPdfError('Please choose a PDF file.')
      e.target.value = ''
      return
    }
    setPendingDiagnosticPdf(file)
    setProfile({ diagnosticReportPdfName: file.name })
    navigate('/diagnostics?flow=import', { replace: true })
  }

  useEffect(() => {
    if (profile.onboardingComplete && !finishedThisSession && !diagnosticsChoiceOpen) {
      navigate('/dashboard', { replace: true })
    }
  }, [diagnosticsChoiceOpen, finishedThisSession, navigate, profile.onboardingComplete])

  const meta = STEP_META[step]
  const saveLabel =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'saved'
        ? 'Saved'
        : saveStatus === 'error'
          ? 'Save failed'
          : ''

  const baselineDisplay =
    local.baselineUnknown || local.baselineScore == null ? 502 : local.baselineScore

  return (
    <div className="onboarding-shell relative min-h-dvh">
      <input
        ref={diagnosticPdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={onDiagnosticPdfSelected}
      />
      <DiagnosticsChoiceModal
        open={diagnosticsChoiceOpen}
        importFileError={importPdfError}
        onChooseTake={() => navigate('/diagnostics/test', { replace: true })}
        onChooseImport={openDiagnosticPdfPicker}
        onChooseSkipStudyPlan={() => navigate('/study-plan', { replace: true })}
      />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[#e8b4a2]/40 blur-[80px]" />
        <div className="absolute -left-20 top-[28%] h-72 w-72 rounded-full bg-[#a8c5b4]/45 blur-[72px]" />
        <div className="absolute bottom-[-10%] left-[20%] h-96 w-96 rounded-full bg-[#c9b8e8]/30 blur-[90px]" />
        <div className="absolute bottom-24 right-[-5%] h-56 w-56 rounded-full bg-[#f0d4c4]/50 blur-3xl" />
      </div>

      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pb-44 pt-5 md:px-8 md:pb-16 md:pt-8 lg:px-10">
        <header className="onboarding-header mb-6 flex flex-col gap-3 lg:mb-8">
          <div className="flex items-center justify-between gap-3">
            <span className="onboarding-serif text-lg font-semibold tracking-tight pe-text">ProEdge</span>
            <ThemeToggle placement="header" />
          </div>
          <div className="flex items-center justify-between gap-3 text-xs font-semibold pe-muted">
            <span>
              Step {step + 1} of 5
            </span>
            <div className="flex items-center gap-3">
              {saveLabel ? <span aria-live="polite">{saveLabel}</span> : null}
              <button
                type="button"
                className="underline-offset-4 hover:underline"
                onClick={() => {
                  logout()
                  navigate('/login', { replace: true })
                }}
              >
                Log out
              </button>
            </div>
          </div>
        </header>
        <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-[var(--pe-border)]" aria-hidden>
          <div
            className="h-full rounded-full bg-[#5f7f6a] transition-[width] duration-300"
            style={{ width: `${((step + 1) / 5) * 100}%` }}
          />
        </div>

        <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:gap-12 xl:gap-16">
          <aside className="shrink-0 lg:sticky lg:top-8 lg:w-72 xl:w-80">
            <OnboardingSideStepper
              steps={STEPPER_STEPS}
              currentStep={step}
              onStepSelect={(i) => {
                if (i <= step || i === 4) goToStep(i, false)
              }}
            />
          </aside>

          <div className="min-w-0 flex-1">
            <h1 className="onboarding-serif mb-3 text-left text-[1.65rem] font-semibold leading-[1.2] pe-heading md:text-3xl lg:text-4xl">
              {meta.title}
            </h1>
            <p className="mb-6 max-w-xl text-left text-[0.95rem] leading-relaxed pe-muted md:text-base">
              {meta.subtitle}
            </p>
            {oauthNote ? (
              <p className="mb-6 rounded-xl bg-[var(--pe-panel-bg)] px-4 py-3 text-sm pe-text">{oauthNote}</p>
            ) : null}

            <div className="flex flex-col gap-6">
              {step === 0 && (
                <>
                  <SoftPanel>
                    <p className="mb-3 text-sm font-semibold pe-text">What should we call you?</p>
                    <label htmlFor="ob-name" className="sr-only">Preferred name</label>
                    <input
                      id="ob-name"
                      className="onboarding-input"
                      value={local.name}
                      onChange={(e) => update({ name: e.target.value })}
                      placeholder="First name is perfect"
                      autoComplete="given-name"
                    />
                    <FieldError message={showErrors ? issueMap.get('name') : undefined} />
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-1 text-sm font-semibold pe-text">Where are you right now?</p>
                    <div className="mt-4 flex flex-col gap-3">
                      {STUDY_STATUSES.map((s) => {
                        const on = local.studyStatus === s
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => update({ studyStatus: s })}
                            className={`onboarding-study-status-option flex w-full items-center rounded-2xl border-2 px-5 py-4 text-left text-[0.95rem] font-semibold transition-all duration-200 ${
                              on
                                ? 'onboarding-study-status-option--selected border-[#4f705c] bg-[var(--pe-chip-bg)] pe-heading shadow-[0_4px_20px_-8px_rgba(95,127,106,0.35)]'
                                : 'border-transparent bg-[var(--pe-card-bg-solid)] pe-text shadow-sm hover:border-[var(--pe-border)] hover:shadow-md'
                            }`}
                          >
                            {STUDY_STATUS_LABELS[s]}
                          </button>
                        )
                      })}
                    </div>
                    <FieldError message={showErrors ? issueMap.get('studyStatus') : undefined} />
                  </SoftPanel>
                  <SoftPanel>
                    <div className="mb-1 flex items-baseline justify-between gap-3">
                      <p className="text-sm font-semibold pe-text">Realistic study hours / day</p>
                      <span className="onboarding-serif text-2xl font-semibold pe-accent">{local.hoursPerDay}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={12}
                      step={1}
                      className="onboarding-range"
                      value={local.hoursPerDay}
                      onChange={(e) => update({ hoursPerDay: Number(e.target.value) })}
                      aria-label="Hours available per day"
                    />
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-3 text-sm font-semibold pe-text">Study load shape</p>
                    <div className="onboarding-load-shape flex rounded-2xl bg-[var(--pe-panel-bg)] p-1.5">
                      <button type="button" className={`flex-1 rounded-xl py-3.5 text-sm font-semibold pe-heading ${local.fullTimeStudying ? 'bg-[var(--pe-card-bg-solid)] shadow-md' : 'onboarding-segment-muted'}`} onClick={() => update({ fullTimeStudying: true })}>
                        Full-time focus
                      </button>
                      <button type="button" className={`flex-1 rounded-xl py-3.5 text-sm font-semibold pe-heading ${!local.fullTimeStudying ? 'bg-[var(--pe-card-bg-solid)] shadow-md' : 'onboarding-segment-muted'}`} onClick={() => update({ fullTimeStudying: false })}>
                        Around school / work
                      </button>
                    </div>
                  </SoftPanel>
                </>
              )}

              {step === 1 && (
                <>
                  <SoftPanel>
                    <p className="mb-4 text-sm font-semibold pe-text">Score snapshot</p>
                    <div className="grid gap-6 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide pe-subtle">Target score</p>
                        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--pe-panel-bg)] px-2 py-2">
                          <button type="button" className="onboarding-score-step flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--pe-card-bg-solid)] text-lg font-medium pe-text shadow-sm" onClick={() => update({ targetScore: Math.max(472, local.targetScore - 1) })} aria-label="Decrease target score">−</button>
                          <span className="onboarding-serif text-3xl font-semibold tabular-nums pe-heading">{local.targetScore}</span>
                          <button type="button" className="onboarding-score-step flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--pe-card-bg-solid)] text-lg font-medium pe-text shadow-sm" onClick={() => update({ targetScore: Math.min(528, local.targetScore + 1) })} aria-label="Increase target score">+</button>
                        </div>
                        <McatScoreTrack value={local.targetScore} />
                      </div>
                      <div>
                        <p className="mb-2 text-xs font-medium uppercase tracking-wide pe-subtle">Baseline / last FL</p>
                        {local.baselineUnknown ? (
                          <p className="rounded-2xl bg-[var(--pe-panel-bg)] px-4 py-6 text-center text-sm pe-muted">
                            Baseline unknown. We will not invent a score.
                          </p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--pe-panel-bg)] px-2 py-2">
                              <button type="button" className="onboarding-score-step flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--pe-card-bg-solid)] text-lg font-medium pe-text shadow-sm" onClick={() => update({ baselineUnknown: false, baselineScore: Math.max(472, (local.baselineScore ?? 500) - 1) })} aria-label="Decrease baseline score">−</button>
                              <span className="onboarding-serif text-3xl font-semibold tabular-nums pe-heading">{baselineDisplay}</span>
                              <button type="button" className="onboarding-score-step flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--pe-card-bg-solid)] text-lg font-medium pe-text shadow-sm" onClick={() => update({ baselineUnknown: false, baselineScore: Math.min(528, (local.baselineScore ?? 500) + 1) })} aria-label="Increase baseline score">+</button>
                            </div>
                            <McatScoreTrack value={baselineDisplay} />
                          </>
                        )}
                        <button
                          type="button"
                          className="mt-3 text-sm font-semibold pe-accent underline-offset-4 hover:underline"
                          onClick={() =>
                            update(
                              local.baselineUnknown
                                ? { baselineUnknown: false, baselineScore: local.baselineScore ?? 500 }
                                : { baselineUnknown: true, baselineScore: null },
                            )
                          }
                        >
                          {local.baselineUnknown ? 'I know my baseline score' : 'I don’t know my baseline yet'}
                        </button>
                        <FieldError message={showErrors ? issueMap.get('baselineScore') : undefined} />
                      </div>
                    </div>
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-3 text-sm font-semibold pe-text">Exam date</p>
                    <input
                      id="ob-exam"
                      type="date"
                      min={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                      className="onboarding-input"
                      value={local.examDate}
                      onChange={(e) => update({ examDate: e.target.value })}
                    />
                    <FieldError message={showErrors ? issueMap.get('examDate') : undefined} />
                  </SoftPanel>
                </>
              )}

              {step === 2 && (
                <>
                  <GoogleCalendarConnectCard
                    hoursPerDay={local.hoursPerDay}
                    returnTo="/onboarding"
                    onboardingStep={2}
                    beforeRedirect={flushDraft}
                    windowStart={local.preferredStudyStartMin}
                    windowEnd={local.preferredStudyEndMin}
                    showWindows
                  />
                  <SoftPanel>
                    <p className="mb-1 text-sm font-semibold pe-text">Which days can you study?</p>
                    <p className="mb-4 text-sm pe-muted">
                      Select your weekly study days. You can continue without Google Calendar.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAYS.map((day) => {
                        const on = local.studyDays.includes(day.id)
                        return (
                          <button
                            key={day.id}
                            type="button"
                            onClick={() =>
                              update({
                                studyDays: on
                                  ? local.studyDays.filter((d) => d !== day.id)
                                  : [...local.studyDays, day.id].sort((a, b) => a - b),
                              })
                            }
                            className={`rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${
                              on ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'
                            }`}
                          >
                            {day.label}
                          </button>
                        )
                      })}
                    </div>
                    <FieldError message={showErrors ? issueMap.get('studyDays') : undefined} />
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-3 text-sm font-semibold pe-text">Preferred study hours</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="text-sm pe-text">
                        Start
                        <input
                          type="time"
                          className="onboarding-input mt-2"
                          value={minutesToTimeInput(local.preferredStudyStartMin)}
                          onChange={(e) => {
                            const mins = timeInputToMinutes(e.target.value)
                            if (mins != null) update({ preferredStudyStartMin: mins })
                          }}
                        />
                      </label>
                      <label className="text-sm pe-text">
                        End
                        <input
                          type="time"
                          className="onboarding-input mt-2"
                          value={minutesToTimeInput(local.preferredStudyEndMin)}
                          onChange={(e) => {
                            const mins = timeInputToMinutes(e.target.value)
                            if (mins != null) update({ preferredStudyEndMin: mins })
                          }}
                        />
                      </label>
                    </div>
                    <FieldError message={showErrors ? issueMap.get('preferredStudyHours') : undefined} />
                    {connected ? (
                      <p className="mt-3 text-xs pe-muted">
                        Free windows above already exclude personal busy events and stay inside this preferred range.
                      </p>
                    ) : (
                      <p className="mt-3 text-xs pe-muted">
                        Continue without Google Calendar if you prefer to plan from these weekly hours only.
                      </p>
                    )}
                  </SoftPanel>
                </>
              )}

              {step === 3 && (
                <>
                  <SoftPanel>
                    <p className="mb-1 text-sm font-semibold pe-text">Resources in rotation</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {RESOURCE_OPTIONS.map((r) => {
                        const on = local.resources.includes(r)
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              const next = toggleInList(local.resources, r)
                              update({
                                resources: next,
                                resourcesUndecided: false,
                                ...(r === 'Other' && !next.includes('Other') ? { resourceOtherDetail: '' } : {}),
                              })
                            }}
                            className={`rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${on ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'}`}
                          >
                            {r}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      className={`mt-4 rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${local.resourcesUndecided ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'}`}
                      onClick={() => update({ resourcesUndecided: true, resources: [], resourceOtherDetail: '' })}
                    >
                      I haven’t chosen my study resources yet
                    </button>
                    {local.resources.includes('Other') ? (
                      <input
                        className="onboarding-input mt-4"
                        value={local.resourceOtherDetail}
                        onChange={(e) => update({ resourceOtherDetail: e.target.value })}
                        placeholder="Name the other resource"
                      />
                    ) : null}
                    <FieldError message={showErrors ? issueMap.get('resources') ?? issueMap.get('resourceOtherDetail') : undefined} />
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-1 text-sm font-semibold pe-text">Anki decks</p>
                    <p className="mb-4 text-sm pe-muted">Optional. We’ll phrase reviews to match your deck names when you use Anki.</p>
                    <div className="flex flex-wrap gap-2">
                      {ANKI_OPTIONS.map((r) => {
                        const on = local.ankiDecks.includes(r)
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() =>
                              update({
                                ankiStatus: 'selected',
                                ankiDecks: toggleInList(local.ankiDecks, r),
                              })
                            }
                            className={`rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${on ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'}`}
                          >
                            {r}
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {([
                        ['none', 'I don’t use Anki'],
                        ['undecided', 'Not decided yet'],
                      ] as [AnkiStatus, string][]).map(([status, label]) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => update({ ankiStatus: status, ankiDecks: [] })}
                          className={`rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${local.ankiStatus === status ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <FieldError message={showErrors ? issueMap.get('ankiStatus') ?? issueMap.get('ankiDecks') : undefined} />
                  </SoftPanel>
                  <SoftPanel>
                    <p className="mb-1 text-sm font-semibold pe-text">Sections that feel shaky</p>
                    <p className="mb-4 text-sm pe-muted">Optional. If you are unsure, you can take a diagnostic after saving.</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {WEAK_OPTIONS.map((r) => {
                        const on = local.weakSections.includes(r)
                        return (
                          <button
                            key={r}
                            type="button"
                            onClick={() =>
                              update({
                                weakSectionsUnknown: false,
                                weakSections: toggleInList(local.weakSections, r),
                              })
                            }
                            className={`rounded-2xl border-2 px-4 py-4 text-left text-sm font-semibold pe-heading ${on ? 'onboarding-chip-terra-on border-2' : 'border-transparent bg-[var(--pe-card-bg-solid)] shadow-sm'}`}
                          >
                            {r}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      className={`mt-4 rounded-full border-2 px-4 py-2.5 text-sm font-semibold pe-heading ${local.weakSectionsUnknown ? 'onboarding-chip-sage-on border-2' : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)]'}`}
                      onClick={() => update({ weakSectionsUnknown: true, weakSections: [] })}
                    >
                      I’m not sure — I’ll take a diagnostic
                    </button>
                  </SoftPanel>
                </>
              )}

              {step === 4 && (
                <>
                  {[
                    {
                      title: 'About You',
                      step: 0,
                      lines: [
                        local.name || 'Name missing',
                        local.studyStatus ? STUDY_STATUS_LABELS[local.studyStatus] : 'Status missing',
                        `${local.hoursPerDay} hr/day · ${local.fullTimeStudying ? 'Full-time focus' : 'Around school / work'}`,
                      ],
                    },
                    {
                      title: 'Your MCAT Goals',
                      step: 1,
                      lines: [
                        `Target ${local.targetScore}`,
                        `Baseline ${formatBaselineScore(local.baselineScore, local.baselineUnknown)}`,
                        local.examDate || 'Exam date missing',
                      ],
                    },
                    {
                      title: 'Your Availability',
                      step: 2,
                      lines: [
                        local.studyDays.map((d) => WEEKDAYS[d]?.label).filter(Boolean).join(', ') || 'No study days',
                        `${minutesToTimeInput(local.preferredStudyStartMin)}–${minutesToTimeInput(local.preferredStudyEndMin)}`,
                        connected ? 'Google Calendar connected' : 'Continuing without Google Calendar',
                      ],
                    },
                    {
                      title: 'Study Resources',
                      step: 3,
                      lines: [
                        local.resourcesUndecided ? 'Resources not chosen yet' : local.resources.join(', ') || 'None',
                        local.ankiStatus === 'none'
                          ? 'Does not use Anki'
                          : local.ankiStatus === 'undecided'
                            ? 'Anki not decided yet'
                            : local.ankiDecks.join(', ') || 'No Anki decks',
                        local.weakSectionsUnknown
                          ? 'Weak sections unknown — diagnostic next'
                          : local.weakSections.join(', ') || 'No weak sections selected',
                      ],
                    },
                  ].map((section) => (
                    <SoftPanel key={section.title}>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold pe-text">{section.title}</p>
                          <ul className="mt-2 space-y-1 text-sm pe-muted">
                            {section.lines.map((line) => (
                              <li key={line}>{line}</li>
                            ))}
                          </ul>
                        </div>
                        <button
                          type="button"
                          className="text-sm font-semibold pe-accent"
                          onClick={() => {
                            setEditingFromReview(true)
                            goToStep(section.step, true)
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    </SoftPanel>
                  ))}
                  {finishError ? <FieldError message={finishError} /> : null}
                  {showErrors && issues.length > 0 ? (
                    <FieldError message={firstIssueMessage(issues)} />
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="fixed bottom-[4.75rem] left-0 right-0 z-20 border-t border-[var(--pe-border)]/80 bg-[var(--pe-panel-bg)]/85 px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-lg md:static md:bottom-auto md:mt-12 md:border-0 md:bg-transparent md:p-0 md:pb-0 md:backdrop-blur-none">
          <div className="mx-auto flex max-w-6xl flex-col items-end gap-2 px-0 lg:px-10">
            {showErrors && issues.length > 0 && step < 4 ? (
              <p className="text-sm text-[var(--pe-error-fg)]">{firstIssueMessage(issues)}</p>
            ) : null}
            <div className="flex items-center gap-5 sm:gap-7">
              <button type="button" onClick={goBack} className="onboarding-nav-back inline-flex items-center gap-2 py-2 text-sm font-semibold">
                <ArrowLeftSm />
                {editingFromReview ? 'Back to review' : 'Back'}
              </button>
              {step < 4 ? (
                <button type="button" onClick={goNext} className="pe-btn pe-btn-primary onboarding-nav-next inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm shadow-sm">
                  {editingFromReview ? 'Save and review' : 'Next'}
                  <ArrowRightSm />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={savingFinish}
                  onClick={() => void finishOnboarding()}
                  className="pe-btn pe-btn-primary onboarding-nav-next inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm shadow-sm"
                >
                  {savingFinish ? 'Saving your profile…' : 'Finish'}
                  <ArrowRightSm />
                </button>
              )}
            </div>
            {finishError && step === 4 ? (
              <button type="button" className="text-sm font-semibold pe-accent" onClick={() => void finishOnboarding()}>
                Retry save
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
