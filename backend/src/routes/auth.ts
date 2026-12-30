import { randomBytes } from 'crypto'
import { Router, Request, Response } from 'express'
import { config } from '../config'
import { requireAuth, getLocalEmail } from '../middleware/auth'
import {
  createLocalSession,
  deleteLocalSession,
  ensureLocalAuthSchema,
  getLocalAccount,
  hashPassword,
  readBearerToken,
  updateLocalAccountName,
  updateLocalAccountPassword,
  upsertLocalAccount,
  verifyPassword,
} from '../lib/localAuth'

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

async function issueSession(email: string, name: string) {
  const token = await createLocalSession(email)
  return { email, name, token }
}

const router = Router()

const pendingStates = new Map<string, number>()
const tickets = new Map<
  string,
  { email: string; name: string; createdAt: number }
>()

function loginRedirectUri(): string {
  return (
    process.env.GOOGLE_LOGIN_REDIRECT_URI?.trim() ||
    config.google.redirectUri
  )
}

export function isLoginOAuthState(state: string): boolean {
  return state.startsWith('login.')
}

function frontendLogin(query: string): string {
  return `${config.google.frontendOrigin.replace(/\/$/, '')}/login?${query}`
}

function isGoogleConfigured(): boolean {
  return Boolean(config.google.clientId && config.google.clientSecret)
}

router.get('/google/config', (_req: Request, res: Response) => {
  return res.json({
    configured: isGoogleConfigured(),
    clientId: config.google.clientId || null,
  })
})

router.get('/google/start', (_req: Request, res: Response) => {
  if (!isGoogleConfigured()) {
    return res.redirect(frontendLogin('google=unconfigured'))
  }
  const state = `login.${randomBytes(24).toString('hex')}`
  pendingStates.set(state, Date.now())
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: loginRedirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  })
  return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`)
})

export async function finishGoogleLogin(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const error = typeof req.query.error === 'string' ? req.query.error : ''
    if (error) {
      res.redirect(
        frontendLogin(`google=error&reason=${encodeURIComponent(error)}`),
      )
      return
    }
    const code = typeof req.query.code === 'string' ? req.query.code : ''
    const state = typeof req.query.state === 'string' ? req.query.state : ''
    const started = pendingStates.get(state)
    pendingStates.delete(state)
    if (!code || !started || Date.now() - started > 15 * 60_000) {
      res.redirect(frontendLogin('google=error&reason=invalid_state'))
      return
    }

    const body = new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: loginRedirectUri(),
      grant_type: 'authorization_code',
    })
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    })
    const tokens = (await tokenRes.json()) as {
      access_token?: string
      error_description?: string
    }
    if (!tokenRes.ok || !tokens.access_token) {
      res.redirect(frontendLogin('google=error&reason=token_exchange'))
      return
    }

    const profileRes = await fetch(
      'https://www.googleapis.com/oauth2/v2/userinfo',
      { headers: { Authorization: `Bearer ${tokens.access_token}` } },
    )
    const profile = (await profileRes.json()) as {
      email?: string
      name?: string
      verified_email?: boolean
    }
    if (!profileRes.ok || !profile.email) {
      res.redirect(frontendLogin('google=error&reason=profile'))
      return
    }

    const ticket = randomBytes(24).toString('hex')
    tickets.set(ticket, {
      email: profile.email.trim().toLowerCase(),
      name: (profile.name || profile.email.split('@')[0] || 'Student').trim(),
      createdAt: Date.now(),
    })
    res.redirect(frontendLogin(`googleTicket=${ticket}`))
  } catch (err) {
    console.error('Google login callback error:', err)
    res.redirect(frontendLogin('google=error&reason=callback'))
  }
}

router.get('/google/callback', (req: Request, res: Response) => {
  void finishGoogleLogin(req, res)
})

router.post('/google/ticket', async (req: Request, res: Response) => {
  const ticket =
    typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : ''
  const row = tickets.get(ticket)
  tickets.delete(ticket)
  if (!row || Date.now() - row.createdAt > 5 * 60_000) {
    return res.status(401).json({ error: 'Google sign-in expired. Try again.' })
  }
  try {
    await ensureLocalAuthSchema()
    const existing = await getLocalAccount(row.email)
    const account = await upsertLocalAccount({
      email: row.email,
      name: existing?.name || row.name,
      provider: existing?.provider ?? 'google',
      passwordHash: existing?.passwordHash,
      passwordSalt: existing?.passwordSalt,
      overwrite: Boolean(existing),
    })
    const session = await issueSession(account.email, account.name)
    return res.json(session)
  } catch (err) {
    console.error('POST /auth/google/ticket error:', err)
    return res.status(500).json({ error: 'Google sign-in failed' })
  }
})

router.post('/local/migrate', async (req: Request, res: Response) => {
  try {
    await ensureLocalAuthSchema()
    const email = normalizeEmail(String(req.body?.email ?? ''))
    const name = String(req.body?.name ?? '').trim()
    const provider = req.body?.provider === 'google' ? 'google' : 'password'
    const passwordHash =
      typeof req.body?.passwordHash === 'string' ? req.body.passwordHash : null
    const passwordSalt =
      typeof req.body?.passwordSalt === 'string' ? req.body.passwordSalt : null
    if (!isEmail(email) || !name) {
      return res.status(400).json({ error: 'Email and name are required.' })
    }
    if (provider === 'password' && (!passwordHash || !passwordSalt)) {
      return res.status(400).json({ error: 'Password hash is required.' })
    }
    const existing = await getLocalAccount(email)
    if (existing) {
      return res.json({ email: existing.email, migrated: false })
    }
    await upsertLocalAccount({
      email,
      name,
      passwordHash,
      passwordSalt,
      provider,
    })
    return res.status(201).json({ email, migrated: true })
  } catch (err) {
    console.error('POST /auth/local/migrate error:', err)
    return res.status(500).json({ error: 'Failed to migrate local account' })
  }
})

router.post('/local/signup', async (req: Request, res: Response) => {
  try {
    await ensureLocalAuthSchema()
    const name = String(req.body?.name ?? '').trim()
    const email = normalizeEmail(String(req.body?.email ?? ''))
    const password = String(req.body?.password ?? '')
    if (!name) return res.status(400).json({ error: 'Name is required.' })
    if (!isEmail(email)) return res.status(400).json({ error: 'Email is required.' })
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' })
    }
    if (await getLocalAccount(email)) {
      return res.status(409).json({ error: 'An account with this email already exists.' })
    }
    const hashed = await hashPassword(password)
    const account = await upsertLocalAccount({
      email,
      name,
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
      provider: 'password',
    })
    return res.status(201).json(await issueSession(account.email, account.name))
  } catch (err) {
    console.error('POST /auth/local/signup error:', err)
    return res.status(500).json({ error: 'Failed to create account' })
  }
})

router.post('/local/login', async (req: Request, res: Response) => {
  try {
    await ensureLocalAuthSchema()
    const email = normalizeEmail(String(req.body?.email ?? ''))
    const password = String(req.body?.password ?? '')
    if (!isEmail(email) || !password) {
      return res.status(400).json({ error: 'Email and password are required.' })
    }
    const account = await getLocalAccount(email)
    if (
      !account ||
      !account.passwordHash ||
      !account.passwordSalt ||
      !(await verifyPassword(password, account.passwordSalt, account.passwordHash))
    ) {
      return res.status(401).json({ error: 'Invalid email or password.' })
    }
    return res.json(await issueSession(account.email, account.name))
  } catch (err) {
    console.error('POST /auth/local/login error:', err)
    return res.status(500).json({ error: 'Failed to sign in' })
  }
})

router.post('/local/logout', async (req: Request, res: Response) => {
  try {
    const token = readBearerToken(req.headers.authorization)
    if (token) await deleteLocalSession(token)
    return res.json({ ok: true })
  } catch (err) {
    console.error('POST /auth/local/logout error:', err)
    return res.status(500).json({ error: 'Failed to sign out' })
  }
})

router.post('/local/name', requireAuth, async (req: Request, res: Response) => {
  try {
    const email = getLocalEmail(req)
    const name = String(req.body?.name ?? '').trim()
    if (!email) return res.status(401).json({ error: 'Sign in required' })
    if (!name) return res.status(400).json({ error: 'Name is required.' })
    await updateLocalAccountName(email, name)
    return res.json({ email, name })
  } catch (err) {
    console.error('POST /auth/local/name error:', err)
    return res.status(500).json({ error: 'Failed to update name' })
  }
})

router.post('/local/password', requireAuth, async (req: Request, res: Response) => {
  try {
    const email = getLocalEmail(req)
    const currentPassword = String(req.body?.currentPassword ?? '')
    const nextPassword = String(req.body?.nextPassword ?? '')
    if (!email) return res.status(401).json({ error: 'Sign in required' })
    if (nextPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' })
    }
    const account = await getLocalAccount(email)
    if (!account) return res.status(404).json({ error: 'Account not found.' })
    if (account.passwordHash && account.passwordSalt) {
      if (!(await verifyPassword(currentPassword, account.passwordSalt, account.passwordHash))) {
        return res.status(401).json({ error: 'Current password is incorrect.' })
      }
    }
    const hashed = await hashPassword(nextPassword)
    await updateLocalAccountPassword(email, hashed.hash, hashed.salt)
    return res.json({ ok: true })
  } catch (err) {
    console.error('POST /auth/local/password error:', err)
    return res.status(500).json({ error: 'Failed to update password' })
  }
})

export default router
