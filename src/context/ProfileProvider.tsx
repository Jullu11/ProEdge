import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { defaultProfile, type UserProfile } from '../types/profile'
import { ProfileContext, type ProfileUpdate } from './profile-context'
import { fetchProfile, isBackendApiEnabled, saveProfile } from '../lib/api'
import { refreshAnalyticsCycle } from '../lib/analyticsApi'
import type { AiJournalEntry } from '../types/journal'
import type { StudyDayTodo } from '../types/profile'
import { useAuth } from './useAuth'
import { claimLegacyUserData, profileStorageKey } from '../lib/localSession'
import { isOnboardingComplete } from '../lib/authRouting'
import {
  clearOnboardingDraftMemory,
  readLocalOnboardingDraft,
} from '../lib/onboardingDraft'

function loadLocal(email: string | null): UserProfile {
  if (!email) return { ...defaultProfile }
  try {
    claimLegacyUserData(email)
    const raw = localStorage.getItem(profileStorageKey(email))
    if (!raw) return { ...defaultProfile }
    const parsed = JSON.parse(raw) as Partial<UserProfile>
    const merged = { ...defaultProfile, ...parsed }
    if (parsed.baselineUnknown == null) {
      merged.baselineUnknown = parsed.baselineScore == null
    }
    if (merged.baselineUnknown) merged.baselineScore = null
    return merged
  } catch {
    return { ...defaultProfile }
  }
}

function asAnkiStatus(value: unknown): UserProfile['ankiStatus'] {
  if (value === 'none' || value === 'undecided' || value === 'selected') return value
  return 'selected'
}

/** Merge backend profile fields into the local profile (local wins for UI-only fields). */
function mergeBackend(
  local: UserProfile,
  remote: Awaited<ReturnType<typeof fetchProfile>>,
): UserProfile {
  if (!remote) return local
  const remoteComplete = Boolean(remote.onboardingComplete)
  const localComplete = isOnboardingComplete(local)
  const preferLocalDraft = !remoteComplete && !localComplete

  const baselineUnknown =
    remote.baselineUnknown === true || remote.baselineScore == null
      ? remote.baselineUnknown === true || (!preferLocalDraft && remote.baselineScore == null)
      : false

  return {
    ...local,
    name: preferLocalDraft ? local.name || remote.name || '' : (remote.name ?? local.name),
    studyStatus: preferLocalDraft
      ? local.studyStatus
      : ((remote.studyStatus?.replaceAll('_', '-') as UserProfile['studyStatus']) ||
        local.studyStatus),
    hoursPerDay: preferLocalDraft
      ? local.hoursPerDay
      : (remote.hoursPerDay ?? local.hoursPerDay),
    fullTimeStudying: preferLocalDraft
      ? local.fullTimeStudying
      : remote.studyLoad === 'full_time_focus',
    targetScore: preferLocalDraft
      ? local.targetScore
      : (remote.targetScore ?? local.targetScore),
    baselineUnknown: preferLocalDraft ? local.baselineUnknown : baselineUnknown,
    baselineScore: preferLocalDraft
      ? local.baselineScore
      : baselineUnknown
        ? null
        : (remote.baselineScore ?? local.baselineScore),
    examDate: preferLocalDraft ? local.examDate : (remote.examDate ?? local.examDate),
    studyDays: preferLocalDraft
      ? local.studyDays
      : ((remote.studyDays as number[]) ?? local.studyDays),
    resources: preferLocalDraft
      ? local.resources
      : ((remote.resources as string[]) ?? local.resources),
    resourceOtherDetail: preferLocalDraft
      ? local.resourceOtherDetail
      : (remote.resourceOtherDetail ?? local.resourceOtherDetail),
    resourcesUndecided: preferLocalDraft
      ? local.resourcesUndecided
      : Boolean(remote.resourcesUndecided),
    ankiDecks: preferLocalDraft
      ? local.ankiDecks
      : ((remote.ankiDecks as string[]) ?? local.ankiDecks),
    ankiStatus: preferLocalDraft
      ? local.ankiStatus
      : asAnkiStatus(remote.ankiStatus),
    weakSections: preferLocalDraft
      ? local.weakSections
      : ((remote.weakSections as string[]) ?? local.weakSections),
    weakSectionsUnknown: preferLocalDraft
      ? local.weakSectionsUnknown
      : Boolean(remote.weakSectionsUnknown),
    preferredStudyStartMin: preferLocalDraft
      ? local.preferredStudyStartMin
      : (remote.preferredStudyStartMin ?? local.preferredStudyStartMin),
    preferredStudyEndMin: preferLocalDraft
      ? local.preferredStudyEndMin
      : (remote.preferredStudyEndMin ?? local.preferredStudyEndMin),
    studyCalendarEvents: preferLocalDraft
      ? local.studyCalendarEvents
      : ((remote.studyCalendarEvents as UserProfile['studyCalendarEvents']) ??
        local.studyCalendarEvents),
    onboardingComplete:
      remoteComplete || local.onboardingComplete || isOnboardingComplete(local),
    aiJournalEntries:
      local.aiJournalEntries.length > 0
        ? local.aiJournalEntries
        : ((remote.journalEntries as AiJournalEntry[]) ??
          local.aiJournalEntries),
    studyDayTodos:
      local.studyDayTodos.length > 0
        ? local.studyDayTodos
        : ((remote.studyDayTodos as StudyDayTodo[]) ?? local.studyDayTodos),
  }
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userEmail = user?.email?.trim().toLowerCase() ?? null
  const userName = user?.name?.trim() ?? ''
  const [profile, setProfileState] = useState<UserProfile>(() =>
    loadLocal(userEmail),
  )
  const loadedFor = useRef<string | null>(userEmail)
  const saveTimer = useRef<number | null>(null)
  const [hydratedEmail, setHydratedEmail] = useState<string | null>(userEmail)

  useEffect(() => {
    loadedFor.current = userEmail
    if (!userEmail) {
      setProfileState({ ...defaultProfile })
      setHydratedEmail(null)
      clearOnboardingDraftMemory()
      return
    }
    const local = loadLocal(userEmail)
    if (!local.name.trim() && userName) {
      local.name = userName
    }
    const draft = readLocalOnboardingDraft(userEmail)
    const hydrated = draft?.payload
      ? { ...local, ...draft.payload, onboardingComplete: local.onboardingComplete }
      : local
    setProfileState(hydrated)
    setHydratedEmail(userEmail)
    if (!userEmail) return

    let cancelled = false
    fetchProfile()
      .then((remote) => {
        if (cancelled || !remote || loadedFor.current !== userEmail) return
        setProfileState((prev) => mergeBackend(prev, remote))
      })
      .catch(() => {
        // Backend unavailable — continue with localStorage only (no crash)
      })

    return () => {
      cancelled = true
    }
  }, [userEmail, userName])

  useEffect(() => {
    if (!userEmail || hydratedEmail !== userEmail) return
    try {
      localStorage.setItem(
        profileStorageKey(userEmail),
        JSON.stringify(profile),
      )
    } catch {
      /* ignore */
    }
    if (!isBackendApiEnabled()) return
    if (!isOnboardingComplete(profile)) return
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      saveProfile(profile)
        .then(() => refreshAnalyticsCycle(false))
        .catch(() => {
          /* backend unavailable */
        })
    }, 600)
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [profile, userEmail, hydratedEmail])

  const setProfile = useCallback((p: ProfileUpdate) => {
    setProfileState((prev) => ({
      ...prev,
      ...(typeof p === 'function' ? p(prev) : p),
    }))
  }, [])

  const value = useMemo(() => ({ profile, setProfile }), [profile, setProfile])

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  )
}
