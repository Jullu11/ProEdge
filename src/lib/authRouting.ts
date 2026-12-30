import type { UserProfile } from '../types/profile'

export function isOnboardingComplete(profile: UserProfile): boolean {
  if (profile.onboardingComplete) return true
  return Boolean(
    profile.name.trim() &&
      profile.studyStatus &&
      profile.examDate &&
      profile.resources.length > 0 &&
      profile.ankiDecks.length > 0 &&
      profile.weakSections.length > 0,
  )
}

export function postAuthPath(
  profile: UserProfile,
  opts?: { signup?: boolean },
): string {
  if (opts?.signup) return '/onboarding'
  return isOnboardingComplete(profile) ? '/dashboard' : '/onboarding'
}
