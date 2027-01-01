import { parseGoogleEvent } from './googleCalendarAvailability'
import { isBackendApiEnabled } from './api'
import { apiAuthHeaders } from './localSession'
import type {
  GoogleCalendarConnectionStatus,
  GoogleCalendarEvent,
} from '../types/googleCalendar'

const TOKEN_KEY = 'proedge-gcal-token-v1'
const EVENTS_KEY = 'proedge-gcal-events-v1'
const AUTH_SESSION_KEY = 'proedge-auth-v1'
const GIS_SRC = 'https://accounts.google.com/gsi/client'
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events'

type StoredToken = {
  accessToken: string
  expiresAt: number
}

type StoredEvents = {
  fetchedAt: string
  timeMin: string
  timeMax: string
  events: GoogleCalendarEvent[]
}

type TokenResponse = {
  access_token?: string
  expires_in?: number
  error?: string
  error_description?: string
}

type TokenClient = {
  requestAccessToken: (opts?: { prompt?: string }) => void
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (response: TokenResponse) => void
            error_callback?: (error: {
              type?: string
              message?: string
            }) => void
          }) => TokenClient
          revoke: (token: string, done?: () => void) => void
        }
      }
    }
  }
}

function browserClientId(): string {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''
}

export function isBrowserGoogleCalendarConfigured(): boolean {
  return Boolean(browserClientId())
}

export function currentCalendarUserEmail(): string | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { email?: string }
    const email = parsed?.email?.trim().toLowerCase()
    return email || null
  } catch {
    return null
  }
}

function scopedKey(base: string): string | null {
  const email = currentCalendarUserEmail()
  return email ? `${base}:${email}` : null
}

function readJson<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key) ?? localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeSession(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* ignore */
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* ignore */
  }
}

function clearKey(key: string) {
  try {
    sessionStorage.removeItem(key)
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

function clearLegacySharedKeys() {
  clearKey(TOKEN_KEY)
  clearKey(EVENTS_KEY)
}

function calendarAuthHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...apiAuthHeaders(),
  }
}

function readBrowserToken(): StoredToken | null {
  const key = scopedKey(TOKEN_KEY)
  if (!key) return null
  const token = readJson<StoredToken>(key)
  if (!token?.accessToken || token.expiresAt <= Date.now() + 30_000) return null
  return token
}

export function loadCachedGoogleEvents(): GoogleCalendarEvent[] {
  const key = scopedKey(EVENTS_KEY)
  if (!key) return []
  return readJson<StoredEvents>(key)?.events ?? []
}

function cacheEvents(
  timeMin: string,
  timeMax: string,
  events: GoogleCalendarEvent[],
) {
  const key = scopedKey(EVENTS_KEY)
  if (!key) return
  writeLocal(key, {
    fetchedAt: new Date().toISOString(),
    timeMin,
    timeMax,
    events,
  } satisfies StoredEvents)
}

async function apiJson<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: {
      ...calendarAuthHeaders(),
      ...(options?.headers ?? {}),
    },
    ...options,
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

export async function fetchGoogleCalendarStatus(): Promise<GoogleCalendarConnectionStatus> {
  clearLegacySharedKeys()
  if (!currentCalendarUserEmail()) {
    return {
      configured: isBrowserGoogleCalendarConfigured(),
      connected: false,
      email: null,
      source: 'none',
    }
  }

  if (isBackendApiEnabled()) {
    try {
      const status = await apiJson<{
        configured: boolean
        connected: boolean
        email?: string | null
      }>('/calendar/google/status')
      if (status.configured) {
        return {
          configured: true,
          connected: status.connected,
          email: status.email ?? null,
          source: 'backend',
        }
      }
    } catch {
      /* fall through to browser GIS */
    }
  }

  const token = readBrowserToken()
  return {
    configured: isBrowserGoogleCalendarConfigured(),
    connected: Boolean(token),
    email: null,
    source: isBrowserGoogleCalendarConfigured() ? 'browser' : 'none',
  }
}

export async function startBackendGoogleConnect(opts?: {
  returnTo?: string
  step?: number
}): Promise<void> {
  const params = new URLSearchParams({ json: '1' })
  if (opts?.returnTo) params.set('returnTo', opts.returnTo)
  if (opts?.step != null) params.set('step', String(opts.step))
  const data = await apiJson<{ url?: string; error?: string }>(
    `/calendar/google/start?${params}`,
  )
  if (!data.url) {
    throw new Error(data.error || 'Could not start Google Calendar connect')
  }
  window.location.assign(data.url)
}

function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SRC}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () =>
        reject(new Error('Could not load Google sign-in')),
      )
      return
    }
    const script = document.createElement('script')
    script.src = GIS_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not load Google sign-in'))
    document.head.appendChild(script)
  })
}

export async function connectBrowserGoogleCalendar(): Promise<void> {
  const clientId = browserClientId()
  if (!clientId) {
    throw new Error(
      'Add VITE_GOOGLE_CLIENT_ID to .env.local, or configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API.',
    )
  }
  await loadGis()
  const oauth = window.google?.accounts?.oauth2
  if (!oauth) throw new Error('Google sign-in is unavailable')

  await new Promise<void>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: CALENDAR_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google Calendar permission was not granted',
            ),
          )
          return
        }
        const key = scopedKey(TOKEN_KEY)
        if (!key) {
          reject(new Error('Sign in before connecting Google Calendar'))
          return
        }
        writeSession(key, {
          accessToken: response.access_token,
          expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000,
        } satisfies StoredToken)
        resolve()
      },
      error_callback: (error) => {
        reject(
          new Error(error.message || 'Google Calendar connect was cancelled'),
        )
      },
    })
    client.requestAccessToken({ prompt: 'consent' })
  })
}

async function fetchGoogleEventsWithToken(
  accessToken: string,
  timeMin: string,
  timeMax: string,
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  })
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  )
  if (!res.ok) {
    throw new Error('Could not read Google Calendar events')
  }
  const data = (await res.json()) as { items?: unknown[] }
  return (data.items ?? [])
    .map(parseGoogleEvent)
    .filter((event): event is GoogleCalendarEvent => event != null)
}

export async function fetchGoogleCalendarEvents(
  timeMin: string,
  timeMax: string,
): Promise<GoogleCalendarEvent[]> {
  const status = await fetchGoogleCalendarStatus()
  if (status.source === 'backend' && status.connected) {
    const params = new URLSearchParams({ timeMin, timeMax })
    const data = await apiJson<{ events: GoogleCalendarEvent[] }>(
      `/calendar/google/events?${params}`,
    )
    cacheEvents(timeMin, timeMax, data.events)
    return data.events
  }

  const token = readBrowserToken()
  if (!token) {
    const cached = loadCachedGoogleEvents()
    if (cached.length > 0) return cached
    throw new Error('Connect Google Calendar to read your schedule')
  }
  const events = await fetchGoogleEventsWithToken(
    token.accessToken,
    timeMin,
    timeMax,
  )
  cacheEvents(timeMin, timeMax, events)
  return events
}

export async function disconnectGoogleCalendar(): Promise<void> {
  const status = await fetchGoogleCalendarStatus()
  if (status.source === 'backend' && status.connected) {
    await apiJson('/calendar/google/disconnect', { method: 'POST' })
  }
  const token = readBrowserToken()
  if (token && window.google?.accounts?.oauth2) {
    window.google.accounts.oauth2.revoke(token.accessToken)
  }
  const tokenKey = scopedKey(TOKEN_KEY)
  const eventsKey = scopedKey(EVENTS_KEY)
  if (tokenKey) clearKey(tokenKey)
  if (eventsKey) clearKey(eventsKey)
  clearLegacySharedKeys()
}

export async function insertGoogleStudyBlocks(
  blocks: { title: string; startIso: string; endIso: string }[],
): Promise<number> {
  if (blocks.length === 0) return 0
  const status = await fetchGoogleCalendarStatus()
  if (status.source === 'backend' && status.connected) {
    const data = await apiJson<{ created: number }>(
      '/calendar/google/study-blocks',
      {
        method: 'POST',
        body: JSON.stringify({ blocks }),
      },
    )
    return data.created
  }

  const token = readBrowserToken()
  if (!token) throw new Error('Connect Google Calendar first')
  let created = 0
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  for (const block of blocks) {
    const res = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary: `ProEdge: ${block.title}`.slice(0, 180),
          description:
            'Study block scheduled by ProEdge around your existing events.',
          start: { dateTime: block.startIso, timeZone },
          end: { dateTime: block.endIso, timeZone },
        }),
      },
    )
    if (res.ok) created += 1
  }
  return created
}
