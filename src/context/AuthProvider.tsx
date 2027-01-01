import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { AuthContext, type AuthUser } from './auth-context'
import { claimLegacyUserData } from '../lib/localSession'
import { hashPassword, verifyPassword } from '../lib/passwordHash'
import { isBackendApiEnabled } from '../lib/api'
import {
  changeLocalAccountPasswordRemote,
  loginLocalAccount,
  logoutLocalAccount,
  migrateLocalAccount,
  signupLocalAccount,
  updateLocalAccountNameRemote,
} from '../lib/localAuthApi'
import { clearPendingDiagnosticPdf } from '../lib/pendingDiagnosticPdf'
import {
  clearOnboardingDraftMemory,
  unlockOnboardingDrafts,
} from '../lib/onboardingDraft'

const SESSION_KEY = 'proedge-auth-v1'
const LEGACY_USERS_KEY = 'proedge-users-v1'
const ACCOUNT_KEY_PREFIX = 'proedge-user-v1:'

type StoredUser = AuthUser & {
  password?: string
  passwordHash?: string
  passwordSalt?: string
  provider?: 'password' | 'google'
}

type StoredSession = AuthUser & {
  token?: string
}

function accountKey(email: string) {
  return `${ACCOUNT_KEY_PREFIX}${email.trim().toLowerCase()}`
}

function migrateLegacyUsersList() {
  try {
    const raw = localStorage.getItem(LEGACY_USERS_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as StoredUser[]
    if (Array.isArray(parsed)) {
      for (const user of parsed) {
        if (!user?.email) continue
        const key = accountKey(user.email)
        if (!localStorage.getItem(key)) {
          localStorage.setItem(
            key,
            JSON.stringify({ ...user, email: user.email.trim().toLowerCase() }),
          )
        }
      }
    }
    localStorage.removeItem(LEGACY_USERS_KEY)
  } catch {
    /* ignore */
  }
}

function loadSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredSession
    if (!parsed?.email || !parsed?.name) return null
    if (isBackendApiEnabled() && !parsed.token) return null
    return {
      email: parsed.email,
      name: parsed.name,
      token: parsed.token,
    }
  } catch {
    return null
  }
}

function loadUser(email: string): StoredUser | null {
  try {
    const raw = localStorage.getItem(accountKey(email))
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredUser
    if (!parsed?.email) return null
    return parsed
  } catch {
    return null
  }
}

function saveUser(user: StoredUser) {
  localStorage.setItem(accountKey(user.email), JSON.stringify(user))
}

function listStoredUsers(): StoredUser[] {
  const users: StoredUser[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (!key?.startsWith(ACCOUNT_KEY_PREFIX)) continue
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '') as StoredUser
      if (parsed?.email) users.push(parsed)
    } catch {
      /* ignore bad rows */
    }
  }
  return users
}

function saveSession(user: StoredSession | null) {
  if (!user) {
    localStorage.removeItem(SESSION_KEY)
    return
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(user))
  claimLegacyUserData(user.email)
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

async function passwordMatches(
  user: StoredUser,
  password: string,
): Promise<boolean> {
  if (user.passwordHash && user.passwordSalt) {
    return verifyPassword(password, user.passwordSalt, user.passwordHash)
  }
  return Boolean(user.password) && user.password === password
}

async function withHashedPassword(
  user: StoredUser,
  password: string,
): Promise<StoredUser> {
  const hashed = await hashPassword(password)
  const { password: _legacy, ...rest } = user
  return {
    ...rest,
    passwordHash: hashed.hash,
    passwordSalt: hashed.salt,
    provider: 'password',
  }
}

async function migrateStoredAccounts(): Promise<void> {
  if (!isBackendApiEnabled()) return
  migrateLegacyUsersList()
  for (const user of listStoredUsers()) {
    try {
      const provider =
        user.provider ?? (user.passwordHash ? 'password' : 'google')
      if (
        provider === 'password' &&
        (!user.passwordHash || !user.passwordSalt)
      ) {
        continue
      }
      await migrateLocalAccount({
        email: user.email,
        name: user.name,
        passwordHash: user.passwordHash,
        passwordSalt: user.passwordSalt,
        provider,
      })
    } catch {
      /* API may be down; login can still migrate later */
    }
  }
}

migrateLegacyUsersList()
const existingSession = loadSession()
if (existingSession) claimLegacyUserData(existingSession.email)
void migrateStoredAccounts()

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() =>
    existingSession
      ? { email: existingSession.email, name: existingSession.name }
      : null,
  )

  const login = useCallback(async (email: string, password: string) => {
    const normalized = normalizeEmail(email)
    if (!normalized || !password) {
      throw new Error('Email and password are required.')
    }

    if (isBackendApiEnabled()) {
      try {
        const session = await loginLocalAccount(normalized, password)
        const next = {
          email: session.email,
          name: session.name,
          token: session.token,
        }
        const local = loadUser(normalized)
        if (local && (!local.passwordHash || local.password)) {
          saveUser(await withHashedPassword(local, password))
        }
        saveSession(next)
        setUser({ email: next.email, name: next.name })
        return { email: next.email, name: next.name }
      } catch (err) {
        const local = loadUser(normalized)
        if (!local || !(await passwordMatches(local, password))) {
          throw err instanceof Error
            ? err
            : new Error('Invalid email or password.')
        }
        const hashedLocal =
          !local.passwordHash || !local.passwordSalt || local.password
            ? await withHashedPassword(local, password)
            : local
        saveUser(hashedLocal)
        await migrateLocalAccount({
          email: hashedLocal.email,
          name: hashedLocal.name,
          passwordHash: hashedLocal.passwordHash,
          passwordSalt: hashedLocal.passwordSalt,
          provider: 'password',
        })
        const session = await loginLocalAccount(normalized, password)
        const next = {
          email: session.email,
          name: session.name,
          token: session.token,
        }
        saveSession(next)
        setUser({ email: next.email, name: next.name })
        return { email: next.email, name: next.name }
      }
    }

    const match = loadUser(normalized)
    if (!match || !(await passwordMatches(match, password))) {
      throw new Error('Invalid email or password.')
    }
    if (!match.passwordHash || !match.passwordSalt || match.password) {
      saveUser(await withHashedPassword(match, password))
    }
    const next: AuthUser = { email: match.email, name: match.name }
    saveSession(next)
    setUser(next)
    return next
  }, [])

  const signup = useCallback(
    async (name: string, email: string, password: string) => {
      const trimmedName = name.trim()
      const normalized = normalizeEmail(email)
      if (!trimmedName) throw new Error('Name is required.')
      if (!normalized) throw new Error('Email is required.')
      if (password.length < 6) {
        throw new Error('Password must be at least 6 characters.')
      }
      if (loadUser(normalized)) {
        throw new Error('An account with this email already exists.')
      }

      const hashed = await hashPassword(password)
      const nextUser: StoredUser = {
        name: trimmedName,
        email: normalized,
        passwordHash: hashed.hash,
        passwordSalt: hashed.salt,
        provider: 'password',
      }

      let token: string | undefined
      if (isBackendApiEnabled()) {
        const session = await signupLocalAccount(
          trimmedName,
          normalized,
          password,
        )
        token = session.token
      }

      saveUser(nextUser)
      const session: StoredSession = {
        email: nextUser.email,
        name: nextUser.name,
        token,
      }
      saveSession(session)
      setUser({ email: session.email, name: session.name })
      return { email: session.email, name: session.name }
    },
    [],
  )

  const loginWithGoogle = useCallback(
    async (email: string, name: string, token?: string) => {
      const normalized = normalizeEmail(email)
      const trimmedName = name.trim() || normalized
      if (!normalized) throw new Error('Google account email is missing.')
      if (isBackendApiEnabled() && !token) {
        throw new Error('Google sign-in did not create a session.')
      }

      const existing = loadUser(normalized)
      if (!existing) {
        saveUser({
          email: normalized,
          name: trimmedName,
          provider: 'google',
        })
      }

      const session: StoredSession = {
        email: normalized,
        name: existing?.name || trimmedName,
        token,
      }
      saveSession(session)
      setUser({ email: session.email, name: session.name })
      return { email: session.email, name: session.name }
    },
    [],
  )

  const updateName = useCallback(
    async (name: string) => {
      if (!user) throw new Error('You need to be logged in.')
      const trimmedName = name.trim()
      if (!trimmedName) throw new Error('Name is required.')

      await updateLocalAccountNameRemote(trimmedName)
      const existing = loadUser(user.email)
      if (existing) saveUser({ ...existing, name: trimmedName })
      const token = loadSession()?.token
      const next = { email: user.email, name: trimmedName, token }
      saveSession(next)
      setUser({ email: next.email, name: next.name })
      return { email: next.email, name: next.name }
    },
    [user],
  )

  const changePassword = useCallback(
    async (currentPassword: string, nextPassword: string) => {
      if (!user) throw new Error('You need to be logged in.')
      if (nextPassword.length < 6) {
        throw new Error('Password must be at least 6 characters.')
      }

      const match = loadUser(user.email)
      if (!match) throw new Error('Account not found.')
      if (match.passwordHash || match.password) {
        if (!(await passwordMatches(match, currentPassword))) {
          throw new Error('Current password is incorrect.')
        }
      }

      await changeLocalAccountPasswordRemote(currentPassword, nextPassword)
      saveUser(await withHashedPassword(match, nextPassword))
    },
    [user],
  )

  const logout = useCallback(() => {
    void logoutLocalAccount()
    clearPendingDiagnosticPdf()
    clearOnboardingDraftMemory()
    unlockOnboardingDrafts()
    saveSession(null)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      login,
      signup,
      loginWithGoogle,
      updateName,
      changePassword,
      logout,
    }),
    [user, login, signup, loginWithGoogle, updateName, changePassword, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
