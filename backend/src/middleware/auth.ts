import { auth } from 'express-oauth2-jwt-bearer'
import { Request, Response, NextFunction } from 'express'
import { config } from '../config'
import {
  isJwtShape,
  lookupLocalSession,
  readBearerToken,
} from '../lib/localAuth'

const jwtAuth = auth({
  audience: config.auth0.audience,
  issuerBaseURL: `https://${config.auth0.domain}`,
  tokenSigningAlg: 'RS256',
})

function attachLocalUser(req: Request, email: string): void {
  ;(req as any).auth = {
    header: {},
    payload: { sub: `local:${email}` },
    token: 'local',
  }
}

async function acceptLocalSession(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = readBearerToken(req.headers.authorization)
  if (!token || isJwtShape(token)) {
    res.status(401).json({ error: 'Sign in required' })
    return
  }
  try {
    const session = await lookupLocalSession(token)
    if (!session) {
      res.status(401).json({ error: 'Sign in required' })
      return
    }
    attachLocalUser(req, session.email)
    next()
  } catch (err) {
    console.error('Local session lookup failed:', err)
    res.status(500).json({ error: 'Failed to verify session' })
  }
}

/**
 * Local demo logins must send a backend session token.
 * Knowing an email is no longer enough to read that account.
 * Production Auth0 JWTs are still accepted.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = readBearerToken(req.headers.authorization)

  if (token && isJwtShape(token)) {
    jwtAuth(req, res, next)
    return
  }

  if (config.nodeEnv === 'development') {
    void acceptLocalSession(req, res, next)
    return
  }

  jwtAuth(req, res, next)
}

export function getUserId(req: Request): string {
  const sub = (req as any).auth?.payload?.sub
  if (!sub) throw new Error('No user ID in token')
  return sub as string
}

export function getLocalEmail(req: Request): string | null {
  const sub = (req as any).auth?.payload?.sub
  if (typeof sub !== 'string' || !sub.startsWith('local:')) return null
  return sub.slice('local:'.length)
}

/** Normalize a local demo-auth email into a stable per-account user id. */
export function localCalendarUserId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (!email || email.length > 200) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return `local:${email}`
}

/** Calendar routes use the same per-account auth as the rest of the API. */
export const requireCalendarAuth = requireAuth

export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => next())
}
