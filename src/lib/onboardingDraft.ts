import type { UserProfile } from '../types/profile'
import { scopedStorageKey } from './localSession'
import { isBackendApiEnabled } from './api'
import { apiAuthHeaders } from './localSession'

const DRAFT_KEY = 'proedge-onboarding-draft-v1'

export type OnboardingDraft = {
  currentStep: number
  revision: number
  payload: Partial<UserProfile>
  updatedAt: string
}

export type DraftSaveStatus = 'idle' | 'saving' | 'saved' | 'error'

let memoryDraft: OnboardingDraft | null = null
let memoryEmail: string | null = null
let completedLock = false

export function onboardingDraftStorageKey(email: string): string {
  return scopedStorageKey(DRAFT_KEY, email)
}

export function clearOnboardingDraftMemory(): void {
  memoryDraft = null
  memoryEmail = null
}

export function lockCompletedOnboardingDrafts(): void {
  completedLock = true
}

export function unlockOnboardingDrafts(): void {
  completedLock = false
}

export function readLocalOnboardingDraft(email: string | null): OnboardingDraft | null {
  if (!email) return null
  if (memoryEmail === email && memoryDraft) return memoryDraft
  try {
    const raw = localStorage.getItem(onboardingDraftStorageKey(email))
    if (!raw) return null
    const parsed = JSON.parse(raw) as OnboardingDraft
    if (!parsed || typeof parsed !== 'object') return null
    memoryEmail = email
    memoryDraft = parsed
    return parsed
  } catch {
    return null
  }
}

export function writeLocalOnboardingDraft(
  email: string,
  draft: OnboardingDraft,
): void {
  if (completedLock) return
  memoryEmail = email
  memoryDraft = draft
  try {
    localStorage.setItem(onboardingDraftStorageKey(email), JSON.stringify(draft))
  } catch {
    /* ignore quota */
  }
}

export function clearLocalOnboardingDraft(email: string | null): void {
  clearOnboardingDraftMemory()
  if (!email) return
  try {
    localStorage.removeItem(onboardingDraftStorageKey(email))
  } catch {
    /* ignore */
  }
}

export function newerDraft(
  a: OnboardingDraft | null,
  b: OnboardingDraft | null,
): OnboardingDraft | null {
  if (!a) return b
  if (!b) return a
  if (a.revision !== b.revision) return a.revision > b.revision ? a : b
  return a.updatedAt >= b.updatedAt ? a : b
}

async function draftReq<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...apiAuthHeaders(options?.headers),
    },
  })
  if (!res.ok) {
    let message = res.statusText
    try {
      const body = (await res.json()) as { error?: string }
      message = body.error ?? message
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export async function fetchRemoteOnboardingDraft(): Promise<OnboardingDraft | null> {
  if (!isBackendApiEnabled()) return null
  const data = await draftReq<{ draft: OnboardingDraft | null }>('/onboarding/draft')
  return data.draft
}

export async function saveRemoteOnboardingDraft(
  draft: OnboardingDraft,
): Promise<{ ignored?: boolean; revision?: number }> {
  if (completedLock) return { ignored: true }
  if (!isBackendApiEnabled()) return { revision: draft.revision }
  return draftReq('/onboarding/draft', {
    method: 'PUT',
    body: JSON.stringify(draft),
  })
}

export async function deleteRemoteOnboardingDraft(): Promise<void> {
  if (!isBackendApiEnabled()) return
  await draftReq('/onboarding/draft', { method: 'DELETE' })
}

export function shouldAcceptRemoteSave(
  sentRevision: number,
  latestRevision: number,
): boolean {
  return sentRevision >= latestRevision
}
