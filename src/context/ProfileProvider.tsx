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

function loadLocal(email: string | null): UserProfile {
  if (!email) return { ...defaultProfile }
  try {
    claimLegacyUserData(email)
    const raw = localStorage.getItem(profileStorageKey(email))
    if (!raw) return { ...defaultProfile }
    return { ...defaultProfile, ...JSON.parse(raw) }
  } catch {
    return { ...defaultProfile }
  }
}

/** Merge backend profile fields into the local profile (local wins for UI-only fields). */
function mergeBackend(
  local: UserProfile,
  remote: Awaited<ReturnType<typeof fetchProfile>>,
): UserProfile {
  if (!remote) return local
  return {
    ...local,
    name: remote.name ?? local.name,
    studyStatus:
      (remote.studyStatus?.replaceAll(
        '_',
        '-',
      ) as UserProfile['studyStatus']) || local.studyStatus,
    hoursPerDay: remote.hoursPerDay ?? local.hoursPerDay,
    fullTimeStudying: remote.studyLoad === 'full_time_focus',
    targetScore: remote.targetScore ?? local.targetScore,
    baselineScore: remote.baselineScore ?? local.baselineScore,
    examDate: remote.examDate ?? local.examDate,
    studyDays: (remote.studyDays as number[]) ?? local.studyDays,
    resources: (remote.resources as string[]) ?? local.resources,
    ankiDecks: (remote.ankiDecks as string[]) ?? local.ankiDecks,
    weakSections: (remote.weakSections as string[]) ?? local.weakSections,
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
    const local = loadLocal(userEmail)
    if (userEmail && !local.name.trim() && userName) {
      local.name = userName
    }
    setProfileState(local)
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
