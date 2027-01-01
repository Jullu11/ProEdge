import { describe, expect, it } from 'vitest'
import { defaultProfile } from '../types/profile'
import {
  validateOnboardingAll,
  validateOnboardingStep,
} from './onboardingValidation'

const complete = {
  ...defaultProfile,
  name: 'Jai',
  studyStatus: 'full-time-student' as const,
  examDate: '2027-06-01',
  studyDays: [1, 3, 5],
  resourcesUndecided: true,
  ankiStatus: 'none' as const,
  baselineUnknown: true,
  baselineScore: null,
}

describe('onboarding validation', () => {
  it('rejects past exam dates and out-of-range scores', () => {
    const issues = validateOnboardingStep(1, {
      ...complete,
      examDate: '2020-01-01',
      targetScore: 400,
      baselineUnknown: false,
      baselineScore: 600,
    })
    expect(issues.map((i) => i.field)).toEqual(
      expect.arrayContaining(['examDate', 'targetScore', 'baselineScore']),
    )
  })

  it('allows unknown baseline, optional Anki, and undecided resources', () => {
    expect(validateOnboardingAll(complete)).toEqual([])
  })

  it('requires preferred study hours to cover daily hours', () => {
    const issues = validateOnboardingStep(2, {
      ...complete,
      hoursPerDay: 6,
      preferredStudyStartMin: 18 * 60,
      preferredStudyEndMin: 20 * 60,
    })
    expect(issues.some((i) => i.field === 'preferredStudyHours')).toBe(true)
  })
})
