import type { UserProfile } from '../types/profile'

export type OnboardingIssue = {
  field: string
  message: string
}

export const ONBOARDING_STEP_COUNT = 5

function localTodayIso(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function validateOnboardingStep(
  step: number,
  profile: UserProfile,
  now = new Date(),
): OnboardingIssue[] {
  const issues: OnboardingIssue[] = []

  if (step === 0) {
    if (!profile.name.trim()) {
      issues.push({ field: 'name', message: 'Enter a preferred name.' })
    }
    if (!profile.studyStatus) {
      issues.push({ field: 'studyStatus', message: 'Choose your current status.' })
    }
    if (profile.hoursPerDay < 1 || profile.hoursPerDay > 12) {
      issues.push({
        field: 'hoursPerDay',
        message: 'Choose between 1 and 12 study hours per day.',
      })
    }
  }

  if (step === 1) {
    if (!profile.examDate) {
      issues.push({ field: 'examDate', message: 'Choose your exam date.' })
    } else if (profile.examDate < localTodayIso(now)) {
      issues.push({ field: 'examDate', message: 'Exam date cannot be in the past.' })
    }
    if (profile.targetScore < 472 || profile.targetScore > 528) {
      issues.push({
        field: 'targetScore',
        message: 'Target score must be between 472 and 528.',
      })
    }
    if (!profile.baselineUnknown) {
      if (
        profile.baselineScore == null ||
        profile.baselineScore < 472 ||
        profile.baselineScore > 528
      ) {
        issues.push({
          field: 'baselineScore',
          message: 'Enter a baseline from 472 to 528, or mark it unknown.',
        })
      }
    }
  }

  if (step === 2) {
    if (profile.studyDays.length === 0) {
      issues.push({
        field: 'studyDays',
        message: 'Select at least one study day. Google Calendar is optional.',
      })
    }
    const start = profile.preferredStudyStartMin
    const end = profile.preferredStudyEndMin
    if (start < 0 || start > 23 * 60 + 59 || end < 1 || end > 24 * 60) {
      issues.push({
        field: 'preferredStudyHours',
        message: 'Preferred study times must fall within a single day.',
      })
    } else if (end <= start) {
      issues.push({
        field: 'preferredStudyHours',
        message: 'Preferred end time must be after the start time.',
      })
    } else if ((end - start) / 60 + 1e-6 < profile.hoursPerDay) {
      issues.push({
        field: 'preferredStudyHours',
        message:
          'Preferred study window must be at least as long as your daily study hours.',
      })
    }
  }

  if (step === 3) {
    if (!profile.resourcesUndecided && profile.resources.length === 0) {
      issues.push({
        field: 'resources',
        message:
          'Select a study resource, or choose “I haven’t chosen my study resources yet”.',
      })
    }
    if (
      profile.resources.includes('Other') &&
      !profile.resourceOtherDetail.trim()
    ) {
      issues.push({
        field: 'resourceOtherDetail',
        message: 'Name the other study resource.',
      })
    }
    if (profile.ankiStatus === 'selected' && profile.ankiDecks.length === 0) {
      issues.push({
        field: 'ankiDecks',
        message: 'Select an Anki deck, or choose “I don’t use Anki”.',
      })
    }
    if (!profile.ankiStatus && profile.ankiDecks.length === 0) {
      issues.push({
        field: 'ankiStatus',
        message: 'Choose an Anki option, including “I don’t use Anki” or “Not decided yet”.',
      })
    }
  }

  return issues
}

export function validateOnboardingAll(
  profile: UserProfile,
  now = new Date(),
): OnboardingIssue[] {
  return [0, 1, 2, 3].flatMap((step) => validateOnboardingStep(step, profile, now))
}

export function firstIssueMessage(issues: OnboardingIssue[]): string {
  return issues[0]?.message ?? ''
}
