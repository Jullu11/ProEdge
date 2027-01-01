import { describe, expect, it } from 'vitest'
import {
  newerDraft,
  onboardingDraftStorageKey,
  shouldAcceptRemoteSave,
} from './onboardingDraft'

describe('onboarding draft autosave', () => {
  it('scopes draft storage to the authenticated student email', () => {
    expect(onboardingDraftStorageKey('A@Example.com')).toBe(
      'proedge-onboarding-draft-v1:a@example.com',
    )
    expect(onboardingDraftStorageKey('b@example.com')).not.toBe(
      onboardingDraftStorageKey('a@example.com'),
    )
  })

  it('keeps the newer revision when restoring', () => {
    const older = {
      currentStep: 1,
      revision: 2,
      payload: { name: 'Old' },
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    const newer = {
      currentStep: 2,
      revision: 4,
      payload: { name: 'New' },
      updatedAt: '2026-01-01T00:00:01.000Z',
    }
    expect(newerDraft(older, newer)?.payload.name).toBe('New')
  })

  it('ignores stale autosave responses after a newer edit', () => {
    expect(shouldAcceptRemoteSave(3, 5)).toBe(false)
    expect(shouldAcceptRemoteSave(5, 5)).toBe(true)
  })
})
