import { isBackendApiEnabled } from './api'
import { apiAuthHeaders } from './localSession'

export type LocalAuthSession = {
  email: string
  name: string
  token: string
}

async function authReq<T>(
  path: string,
  body?: unknown,
  withSession = false,
): Promise<T> {
  const res = await fetch(`/api/auth${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(withSession ? apiAuthHeaders() : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || 'Authentication failed.')
  }
  return data
}

export async function signupLocalAccount(
  name: string,
  email: string,
  password: string,
): Promise<LocalAuthSession> {
  return authReq<LocalAuthSession>('/local/signup', { name, email, password })
}

export async function loginLocalAccount(
  email: string,
  password: string,
): Promise<LocalAuthSession> {
  return authReq<LocalAuthSession>('/local/login', { email, password })
}

export async function migrateLocalAccount(account: {
  email: string
  name: string
  passwordHash?: string
  passwordSalt?: string
  provider?: 'password' | 'google'
}): Promise<void> {
  if (!isBackendApiEnabled()) return
  await authReq('/local/migrate', account)
}

export async function logoutLocalAccount(): Promise<void> {
  if (!isBackendApiEnabled()) return
  try {
    await authReq('/local/logout', undefined, true)
  } catch {
    /* local logout still proceeds */
  }
}

export async function updateLocalAccountNameRemote(
  name: string,
): Promise<void> {
  if (!isBackendApiEnabled()) return
  await authReq('/local/name', { name }, true)
}

export async function changeLocalAccountPasswordRemote(
  currentPassword: string,
  nextPassword: string,
): Promise<void> {
  if (!isBackendApiEnabled()) return
  await authReq('/local/password', { currentPassword, nextPassword }, true)
}
