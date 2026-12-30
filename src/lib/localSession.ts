const SESSION_KEY = 'proedge-auth-v1'
const PROFILE_KEY = 'proedge-profile-v1'
const REVIEW_KEY = 'proedge-review-v1'
const LEGACY_CLAIM_KEY = 'proedge-legacy-claimed-v1'

type StoredSession = {
  email?: string
  name?: string
  token?: string
}

function readSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    return JSON.parse(raw) as StoredSession
  } catch {
    return null
  }
}

export function currentUserEmail(): string | null {
  const email = readSession()?.email?.trim().toLowerCase()
  return email || null
}

export function currentSessionToken(): string | null {
  const token = readSession()?.token?.trim()
  return token || null
}

export function scopedStorageKey(base: string, email: string): string {
  return `${base}:${email.trim().toLowerCase()}`
}

export function profileStorageKey(email: string): string {
  return scopedStorageKey(PROFILE_KEY, email)
}

export function reviewStorageKey(email: string): string {
  return scopedStorageKey(REVIEW_KEY, email)
}

export function apiAuthHeaders(
  extra?: HeadersInit,
): Record<string, string> {
  const headers: Record<string, string> = {}
  if (extra) {
    const incoming = new Headers(extra)
    incoming.forEach((value, key) => {
      headers[key] = value
    })
  }
  const token = currentSessionToken()
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

/** Move leftover shared keys onto the first account that signs in after the leak fix. */
export function claimLegacyUserData(email: string): void {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return
  try {
    if (localStorage.getItem(LEGACY_CLAIM_KEY)) return

    const profileKey = profileStorageKey(normalized)
    const reviewKey = reviewStorageKey(normalized)
    const legacyProfile = localStorage.getItem(PROFILE_KEY)
    const legacyReview = localStorage.getItem(REVIEW_KEY)

    if (legacyProfile && !localStorage.getItem(profileKey)) {
      localStorage.setItem(profileKey, legacyProfile)
    }
    if (legacyReview && !localStorage.getItem(reviewKey)) {
      localStorage.setItem(reviewKey, legacyReview)
    }

    localStorage.removeItem(PROFILE_KEY)
    localStorage.removeItem(REVIEW_KEY)
    localStorage.setItem(LEGACY_CLAIM_KEY, normalized)
  } catch {
    /* ignore quota / private-mode failures */
  }
}
