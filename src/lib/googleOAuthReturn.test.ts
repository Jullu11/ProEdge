import { describe, expect, it } from 'vitest'
import {
  googleOAuthMessage,
  sanitizeCalendarReturnPath,
  stripGoogleOAuthParams,
} from './googleOAuthReturn'

describe('google oauth return (simulated, not a live Google consent)', () => {
  it('allowlists only internal calendar destinations', () => {
    expect(sanitizeCalendarReturnPath('/onboarding')).toBe('/onboarding')
    expect(sanitizeCalendarReturnPath('/study-plan?x=1')).toBe('/study-plan')
    expect(sanitizeCalendarReturnPath('https://evil.example/calendar')).toBeNull()
    expect(sanitizeCalendarReturnPath('//evil.example')).toBeNull()
    expect(sanitizeCalendarReturnPath('/dashboard')).toBeNull()
  })

  it('explains cancelled and expired simulated returns', () => {
    expect(googleOAuthMessage('cancelled', 'cancelled')).toMatch(/cancelled/i)
    expect(googleOAuthMessage('error', 'expired_state')).toMatch(/expired/i)
  })

  it('strips oauth query params after processing', () => {
    const next = stripGoogleOAuthParams(
      new URLSearchParams('google=connected&reason=ok&keep=1'),
    )
    expect(next.get('google')).toBeNull()
    expect(next.get('reason')).toBeNull()
    expect(next.get('keep')).toBe('1')
  })
})
