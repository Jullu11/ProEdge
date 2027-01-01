import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import { useProfile } from '../context/useProfile'
import { isOnboardingComplete } from '../lib/authRouting'

export function ProtectedRoute({
  children,
  requireOnboarding = false,
}: {
  children: React.ReactNode
  requireOnboarding?: boolean
}) {
  const { isAuthenticated } = useAuth()
  const { profile } = useProfile()
  const location = useLocation()

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (requireOnboarding && !isOnboardingComplete(profile)) {
    return <Navigate to="/onboarding" replace />
  }

  return children
}
