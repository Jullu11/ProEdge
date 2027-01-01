import { describe, expect, it } from 'vitest'
import { defaultProfile } from '../types/profile'
import { isOnboardingComplete, postAuthPath } from './authRouting'

describe('auth routing', () => {
  it('sends new signups to onboarding', () => {
    expect(postAuthPath(defaultProfile, { signup: true })).toBe('/onboarding')
  })

  it('sends returning users with a finished profile to the dashboard', () => {
    const profile = {
      ...defaultProfile,
      name: 'Jai',
      studyStatus: 'full-time-student' as const,
      examDate: '2027-06-01',
      resources: ['UWorld'],
      ankiDecks: ['AnKing'],
      weakSections: ['CARS'],
    }
    expect(isOnboardingComplete(profile)).toBe(true)
    expect(postAuthPath(profile)).toBe('/dashboard')
  })

  it('sends incomplete profiles back to onboarding after login', () => {
    expect(postAuthPath(defaultProfile)).toBe('/onboarding')
  })

  it('keeps finished students complete when Anki and baseline are optional', () => {
    const profile = {
      ...defaultProfile,
      name: 'Jai',
      studyStatus: 'gap-year' as const,
      examDate: '2027-06-01',
      onboardingComplete: true,
      ankiDecks: [],
      baselineUnknown: true,
      baselineScore: null,
    }
    expect(isOnboardingComplete(profile)).toBe(true)
    expect(postAuthPath(profile)).toBe('/dashboard')
  })
})
