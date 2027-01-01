import { Router, Request, Response } from 'express'
import { requireCalendarAuth, getUserId } from '../middleware/auth'
import { config } from '../config'
import { queryOne } from '../lib/db'
import {
  clearTokens,
  consumeOAuthState,
  exchangeCodeForTokens,
  googleAuthUrl,
  insertStudyBlocks,
  isGoogleCalendarConfigured,
  listPrimaryEvents,
  loadTokens,
} from '../lib/googleCalendar'
import {
  calendarFrontendRedirect,
  fallbackCalendarReturnPath,
  parseOnboardingStep,
  sanitizeCalendarReturnPath,
} from '../lib/oauthReturn'
import { finishGoogleLogin, isLoginOAuthState } from './auth'

const router = Router()

function frontendRedirect(
  path: string,
  query: Record<string, string | number | null | undefined>,
): string {
  return calendarFrontendRedirect(config.google.frontendOrigin, path, query)
}

function queryReason(raw: string): string {
  if (raw === 'access_denied') return 'cancelled'
  return raw || 'error'
}

async function fallbackReturnPathForUser(userId?: string | null): Promise<string> {
  if (!userId) return fallbackCalendarReturnPath()
  try {
    const row = await queryOne<{ onboarding_complete: boolean }>(
      `SELECT onboarding_complete FROM profiles WHERE user_id = $1 LIMIT 1`,
      [userId],
    )
    return row?.onboarding_complete ? '/dashboard' : '/onboarding'
  } catch {
    return fallbackCalendarReturnPath()
  }
}

router.get('/google/status', requireCalendarAuth, async (req: Request, res: Response) => {
  try {
    const configured = isGoogleCalendarConfigured()
    if (!configured) {
      return res.json({ configured: false, connected: false, email: null })
    }
    const tokens = await loadTokens(getUserId(req))
    return res.json({
      configured: true,
      connected: Boolean(tokens),
      email: tokens?.email ?? null,
    })
  } catch (err) {
    console.error('GET /calendar/google/status error:', err)
    return res.status(500).json({ error: 'Failed to read Google Calendar status' })
  }
})

router.get('/google/start', requireCalendarAuth, async (req: Request, res: Response) => {
  const returnPath =
    sanitizeCalendarReturnPath(req.query.returnTo) ?? fallbackCalendarReturnPath()
  const onboardingStep = parseOnboardingStep(req.query.step)
  if (!isGoogleCalendarConfigured()) {
    if (req.query.json === '1') {
      return res.status(503).json({ error: 'Google Calendar is not configured' })
    }
    return res.redirect(
      frontendRedirect(returnPath, {
        google: 'unconfigured',
        step: returnPath === '/onboarding' ? onboardingStep : null,
      }),
    )
  }
  const url = await googleAuthUrl(getUserId(req), returnPath, onboardingStep)
  if (req.query.json === '1') {
    return res.json({ url })
  }
  return res.redirect(url)
})

router.get('/google/callback', async (req: Request, res: Response) => {
  let consumed: Awaited<ReturnType<typeof consumeOAuthState>> = null
  try {
    const error = typeof req.query.error === 'string' ? req.query.error : ''
    const state = typeof req.query.state === 'string' ? req.query.state : ''
    if (error && isLoginOAuthState(state)) {
      await finishGoogleLogin(req, res)
      return
    }
    if (isLoginOAuthState(state)) {
      await finishGoogleLogin(req, res)
      return
    }

    consumed = await consumeOAuthState(state)
    const returnPath =
      consumed?.returnPath ?? (await fallbackReturnPathForUser(consumed?.userId))
    const step =
      returnPath === '/onboarding' ? consumed?.onboardingStep ?? null : null

    if (error) {
      const reason = queryReason(error)
      return res.redirect(
        frontendRedirect(returnPath, {
          google: reason === 'cancelled' ? 'cancelled' : 'error',
          reason,
          step,
        }),
      )
    }

    const code = typeof req.query.code === 'string' ? req.query.code : ''
    if (!consumed) {
      return res.redirect(
        frontendRedirect(await fallbackReturnPathForUser(), {
          google: 'error',
          reason: 'invalid_state',
        }),
      )
    }
    if (consumed.expired) {
      return res.redirect(
        frontendRedirect(returnPath, {
          google: 'error',
          reason: 'expired_state',
          step,
        }),
      )
    }
    if (!code) {
      return res.redirect(
        frontendRedirect(returnPath, {
          google: 'error',
          reason: 'invalid_state',
          step,
        }),
      )
    }
    await exchangeCodeForTokens(consumed.userId, code)
    return res.redirect(
      frontendRedirect(returnPath, { google: 'connected', step }),
    )
  } catch (err) {
    console.error('GET /calendar/google/callback error:', err)
    return res.redirect(
      frontendRedirect(
        consumed?.returnPath ??
          (await fallbackReturnPathForUser(consumed?.userId)),
        {
          google: 'error',
          reason: 'token_exchange',
        },
      ),
    )
  }
})

router.post('/google/disconnect', requireCalendarAuth, async (req: Request, res: Response) => {
  try {
    await clearTokens(getUserId(req))
    return res.json({ ok: true })
  } catch (err) {
    console.error('POST /calendar/google/disconnect error:', err)
    return res.status(500).json({ error: 'Failed to disconnect Google Calendar' })
  }
})

router.get('/google/events', requireCalendarAuth, async (req: Request, res: Response) => {
  try {
    const timeMin =
      typeof req.query.timeMin === 'string' ? req.query.timeMin : new Date().toISOString()
    const timeMax =
      typeof req.query.timeMax === 'string'
        ? req.query.timeMax
        : new Date(Date.now() + 42 * 86_400_000).toISOString()
    const events = await listPrimaryEvents(getUserId(req), timeMin, timeMax)
    return res.json({ events })
  } catch (err) {
    console.error('GET /calendar/google/events error:', err)
    const message = err instanceof Error ? err.message : 'Failed to fetch events'
    const status = /not connected|expired/i.test(message) ? 401 : 500
    return res.status(status).json({ error: message })
  }
})

router.post('/google/study-blocks', requireCalendarAuth, async (req: Request, res: Response) => {
  try {
    const raw = Array.isArray(req.body?.blocks) ? req.body.blocks : []
    const blocks = raw
      .map((row: unknown) => {
        if (!row || typeof row !== 'object') return null
        const item = row as Record<string, unknown>
        if (
          typeof item.title !== 'string' ||
          typeof item.startIso !== 'string' ||
          typeof item.endIso !== 'string'
        ) {
          return null
        }
        return {
          title: item.title.slice(0, 180),
          startIso: item.startIso,
          endIso: item.endIso,
        }
      })
      .filter(
        (
          block: { title: string; startIso: string; endIso: string } | null,
        ): block is { title: string; startIso: string; endIso: string } =>
          block != null,
      )
    const created = await insertStudyBlocks(getUserId(req), blocks)
    return res.json({ created })
  } catch (err) {
    console.error('POST /calendar/google/study-blocks error:', err)
    const message = err instanceof Error ? err.message : 'Failed to add study blocks'
    return res.status(500).json({ error: message })
  }
})

export default router
