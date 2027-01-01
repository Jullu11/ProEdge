import { randomBytes } from 'crypto'
import { config } from '../config'
import { execute, queryOne } from './db'
import {
  fallbackCalendarReturnPath,
  parseOnboardingStep,
  sanitizeCalendarReturnPath,
  type CalendarReturnPath,
  type ConsumedOAuthState,
} from './oauthReturn'

export type StoredGoogleTokens = {
  userId: string
  email: string | null
  accessToken: string
  refreshToken: string | null
  expiry: number
  scope: string
}

export type GoogleCalendarEvent = {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  busy: boolean
}

const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
].join(' ')

const memoryTokens = new Map<string, StoredGoogleTokens>()
const pendingStates = new Map<
  string,
  {
    userId: string
    createdAt: number
    returnPath: CalendarReturnPath
    onboardingStep: number | null
  }
>()

export function isGoogleCalendarConfigured(): boolean {
  return Boolean(config.google.clientId && config.google.clientSecret)
}

export async function cleanupExpiredOAuthStates(): Promise<void> {
  try {
    await execute(
      `DELETE FROM google_calendar_oauth_states
       WHERE expires_at <= NOW()
          OR (consumed_at IS NOT NULL AND consumed_at < NOW() - INTERVAL '1 day')`,
    )
  } catch (err) {
    console.warn('Google Calendar OAuth state cleanup skipped:', err)
  }
}

export async function googleAuthUrl(
  userId: string,
  returnPathRaw?: unknown,
  onboardingStepRaw?: unknown,
): Promise<string> {
  await cleanupExpiredOAuthStates()
  const state = randomBytes(24).toString('hex')
  const returnPath =
    sanitizeCalendarReturnPath(returnPathRaw) ?? fallbackCalendarReturnPath()
  const onboardingStep =
    returnPath === '/onboarding' ? parseOnboardingStep(onboardingStepRaw) : null
  pendingStates.set(state, {
    userId,
    createdAt: Date.now(),
    returnPath,
    onboardingStep,
  })
  try {
    await execute(
      `INSERT INTO google_calendar_oauth_states
         (state, user_id, return_path, onboarding_step, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + INTERVAL '15 minutes')`,
      [state, userId, returnPath, onboardingStep],
    )
  } catch (err) {
    console.warn('Google Calendar OAuth state DB save skipped:', err)
  }
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.redirectUri,
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

export async function consumeOAuthState(
  state: string,
): Promise<ConsumedOAuthState | null> {
  if (!state) return null
  try {
    const row = await queryOne<{
      user_id: string
      return_path: string
      onboarding_step: number | null
      expires_at: string | Date
    }>(
      `UPDATE google_calendar_oauth_states
       SET consumed_at = NOW()
       WHERE state = $1
         AND consumed_at IS NULL
         AND expires_at > NOW()
       RETURNING user_id, return_path, onboarding_step, expires_at`,
      [state],
    )
    pendingStates.delete(state)
    if (row) {
      const returnPath =
        sanitizeCalendarReturnPath(row.return_path) ?? fallbackCalendarReturnPath()
      await cleanupExpiredOAuthStates()
      return {
        userId: row.user_id,
        returnPath,
        onboardingStep: parseOnboardingStep(row.onboarding_step),
        expired: false,
      }
    }

    const leftover = await queryOne<{
      user_id: string
      return_path: string
      onboarding_step: number | null
      expires_at: string | Date
      consumed_at: string | Date | null
    }>(
      `SELECT user_id, return_path, onboarding_step, expires_at, consumed_at
       FROM google_calendar_oauth_states
       WHERE state = $1`,
      [state],
    )
    if (leftover && leftover.consumed_at == null) {
      const returnPath =
        sanitizeCalendarReturnPath(leftover.return_path) ?? fallbackCalendarReturnPath()
      await execute(
        `UPDATE google_calendar_oauth_states
         SET consumed_at = NOW()
         WHERE state = $1 AND consumed_at IS NULL`,
        [state],
      )
      await cleanupExpiredOAuthStates()
      return {
        userId: leftover.user_id,
        returnPath,
        onboardingStep: parseOnboardingStep(leftover.onboarding_step),
        expired: true,
      }
    }
    await cleanupExpiredOAuthStates()
  } catch (err) {
    console.warn('Google Calendar OAuth state DB consume skipped:', err)
  }

  const pending = pendingStates.get(state)
  pendingStates.delete(state)
  if (!pending) return null
  return {
    userId: pending.userId,
    returnPath: pending.returnPath,
    onboardingStep: pending.onboardingStep,
    expired: Date.now() - pending.createdAt > 15 * 60_000,
  }
}

async function persistTokens(tokens: StoredGoogleTokens): Promise<void> {
  memoryTokens.set(tokens.userId, tokens)
  try {
    await execute(
      `INSERT INTO users (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [tokens.userId],
    )
    await execute(
      `INSERT INTO google_calendar_connections
         (user_id, email, access_token, refresh_token, expiry_ms, scope, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         email = EXCLUDED.email,
         access_token = EXCLUDED.access_token,
         refresh_token = COALESCE(EXCLUDED.refresh_token, google_calendar_connections.refresh_token),
         expiry_ms = EXCLUDED.expiry_ms,
         scope = EXCLUDED.scope,
         updated_at = NOW()`,
      [
        tokens.userId,
        tokens.email,
        tokens.accessToken,
        tokens.refreshToken,
        tokens.expiry,
        tokens.scope,
      ],
    )
  } catch (err) {
    console.warn('Google Calendar token DB save skipped:', err)
  }
}

export async function loadTokens(userId: string): Promise<StoredGoogleTokens | null> {
  try {
    const row = await queryOne<{
      email: string | null
      access_token: string
      refresh_token: string | null
      expiry_ms: string | number
      scope: string
    }>(
      `SELECT email, access_token, refresh_token, expiry_ms, scope
       FROM google_calendar_connections
       WHERE user_id = $1`,
      [userId],
    )
    if (row) {
      const tokens: StoredGoogleTokens = {
        userId,
        email: row.email,
        accessToken: row.access_token,
        refreshToken: row.refresh_token,
        expiry: Number(row.expiry_ms),
        scope: row.scope,
      }
      memoryTokens.set(userId, tokens)
      return tokens
    }
  } catch (err) {
    console.warn('Google Calendar token DB read skipped:', err)
  }
  return memoryTokens.get(userId) ?? null
}

export async function clearTokens(userId: string): Promise<void> {
  const existing = await loadTokens(userId)
  memoryTokens.delete(userId)
  if (existing?.accessToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(existing.accessToken)}`,
        { method: 'POST' },
      )
    } catch {
      /* ignore revoke failures */
    }
  }
  try {
    await execute(`DELETE FROM google_calendar_connections WHERE user_id = $1`, [
      userId,
    ])
  } catch (err) {
    console.warn('Google Calendar token DB delete skipped:', err)
  }
}

type TokenResponse = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  id_token?: string
  error?: string
  error_description?: string
}

function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null
  const payload = idToken.split('.')[1]
  if (!payload) return null
  try {
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email?: string
    }
    return json.email ?? null
  } catch {
    return null
  }
}

export async function exchangeCodeForTokens(
  userId: string,
  code: string,
): Promise<StoredGoogleTokens> {
  const body = new URLSearchParams({
    code,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    redirect_uri: config.google.redirectUri,
    grant_type: 'authorization_code',
  })
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = (await res.json()) as TokenResponse
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Google token exchange failed')
  }
  const tokens: StoredGoogleTokens = {
    userId,
    email: emailFromIdToken(data.id_token),
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiry: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? SCOPES,
  }
  await persistTokens(tokens)
  return tokens
}

async function refreshAccessToken(
  tokens: StoredGoogleTokens,
): Promise<StoredGoogleTokens> {
  if (!tokens.refreshToken) {
    throw new Error('Google Calendar session expired. Connect again.')
  }
  const body = new URLSearchParams({
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  })
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const data = (await res.json()) as TokenResponse
  if (!res.ok || !data.access_token) {
    throw new Error('Google Calendar session expired. Connect again.')
  }
  const next: StoredGoogleTokens = {
    ...tokens,
    accessToken: data.access_token,
    expiry: Date.now() + (data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? tokens.scope,
  }
  await persistTokens(next)
  return next
}

export async function getValidAccessToken(userId: string): Promise<StoredGoogleTokens> {
  const tokens = await loadTokens(userId)
  if (!tokens) throw new Error('Google Calendar is not connected')
  if (tokens.expiry > Date.now() + 60_000) return tokens
  return refreshAccessToken(tokens)
}

function parseGoogleEvent(raw: unknown): GoogleCalendarEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const id = typeof item.id === 'string' ? item.id : ''
  const title =
    typeof item.summary === 'string' && item.summary.trim()
      ? item.summary.trim()
      : 'Busy'
  const startObj =
    item.start && typeof item.start === 'object'
      ? (item.start as Record<string, unknown>)
      : null
  const endObj =
    item.end && typeof item.end === 'object'
      ? (item.end as Record<string, unknown>)
      : null
  if (!id || !startObj || !endObj) return null
  const allDay = typeof startObj.date === 'string'
  const start =
    (typeof startObj.dateTime === 'string' && startObj.dateTime) ||
    (typeof startObj.date === 'string' && startObj.date) ||
    ''
  const end =
    (typeof endObj.dateTime === 'string' && endObj.dateTime) ||
    (typeof endObj.date === 'string' && endObj.date) ||
    ''
  if (!start || !end) return null
  const attendees = Array.isArray(item.attendees) ? item.attendees : []
  const selfDeclined = attendees.some((row) => {
    if (!row || typeof row !== 'object') return false
    const a = row as Record<string, unknown>
    return a.self === true && a.responseStatus === 'declined'
  })
  return {
    id,
    title: title.slice(0, 180),
    start,
    end,
    allDay,
    busy:
      item.transparency !== 'transparent' &&
      item.status !== 'cancelled' &&
      !selfDeclined,
  }
}

export async function listPrimaryEvents(
  userId: string,
  timeMin: string,
  timeMax: string,
): Promise<GoogleCalendarEvent[]> {
  const tokens = await getValidAccessToken(userId)
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '250',
  })
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
    { headers: { Authorization: `Bearer ${tokens.accessToken}` } },
  )
  if (!res.ok) {
    throw new Error('Could not read Google Calendar events')
  }
  const data = (await res.json()) as { items?: unknown[] }
  return (data.items ?? [])
    .map(parseGoogleEvent)
    .filter((event): event is GoogleCalendarEvent => event != null)
}

export async function insertStudyBlocks(
  userId: string,
  blocks: { title: string; startIso: string; endIso: string }[],
): Promise<number> {
  const tokens = await getValidAccessToken(userId)
  let created = 0
  for (const block of blocks.slice(0, 40)) {
    const res = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          summary: `ProEdge: ${block.title}`.slice(0, 180),
          description:
            'Study block scheduled by ProEdge around your existing events.',
          start: { dateTime: block.startIso },
          end: { dateTime: block.endIso },
        }),
      },
    )
    if (res.ok) created += 1
  }
  return created
}
