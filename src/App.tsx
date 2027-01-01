import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { AuthProvider } from './context/AuthProvider'
import { ProfileProvider } from './context/ProfileProvider'
import { useAuth } from './context/useAuth'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AiAnalyticsPage } from './pages/AiAnalyticsPage'
import { AiJournalPage } from './pages/AiJournalPage'
import { CalendarPage } from './pages/CalendarPage'
import { CarsPracticePage } from './pages/CarsPracticePage'
import { DashboardPage } from './pages/DashboardPage'
import { DiagnosticExamPage } from './pages/DiagnosticExamPage'
import { DiagnosticPage } from './pages/DiagnosticPage'
import { DiagnosticResultsPage } from './pages/DiagnosticResultsPage'
import { DiagnosticTestPage } from './pages/DiagnosticTestPage'
import { DiagnosticsPage } from './pages/DiagnosticsPage'
import { LandingPage } from './pages/LandingPage'
import { LoginPage } from './pages/LoginPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { PostQuestionnairePage } from './pages/PostQuestionnairePage'
import { StudyPlanPage } from './pages/StudyPlanPage'
import { ChatAssistantWidget } from './components/ChatAssistantWidget'
import { ThemeToggle } from './components/ThemeToggle'
import { ReviewProvider } from './context/ReviewProvider'
import { GoogleCalendarProvider } from './context/GoogleCalendarProvider'
import { ReviewAnalyticsPage } from './pages/ReviewAnalyticsPage'
import { ReviewErrorsPage } from './pages/ReviewErrorsPage'
import { ReviewHubPage } from './pages/ReviewHubPage'
import { ReviewSessionPage } from './pages/ReviewSessionPage'
import { ProfilePage } from './pages/ProfilePage'

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/profile"
        element={
          <ProtectedRoute requireOnboarding>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/onboarding"
        element={
          <ProtectedRoute>
            <OnboardingPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/post-questionnaire"
        element={
          <ProtectedRoute requireOnboarding>
            <PostQuestionnairePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute requireOnboarding>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/practice/cars"
        element={
          <ProtectedRoute requireOnboarding>
            <CarsPracticePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/review"
        element={
          <ProtectedRoute requireOnboarding>
            <ReviewHubPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/review/session/:sessionId"
        element={
          <ProtectedRoute requireOnboarding>
            <ReviewSessionPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/review/analytics"
        element={
          <ProtectedRoute requireOnboarding>
            <ReviewAnalyticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/review/errors"
        element={
          <ProtectedRoute requireOnboarding>
            <ReviewErrorsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/calendar"
        element={
          <ProtectedRoute requireOnboarding>
            <CalendarPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/analytics"
        element={
          <ProtectedRoute requireOnboarding>
            <AiAnalyticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/journal"
        element={
          <ProtectedRoute requireOnboarding>
            <AiJournalPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/study-plan"
        element={
          <ProtectedRoute requireOnboarding>
            <StudyPlanPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/diagnostics/test"
        element={
          <ProtectedRoute requireOnboarding>
            <DiagnosticTestPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/diagnostics/results"
        element={
          <ProtectedRoute requireOnboarding>
            <DiagnosticResultsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/diagnostics"
        element={
          <ProtectedRoute requireOnboarding>
            <DiagnosticsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/diagnostic/exam"
        element={
          <ProtectedRoute requireOnboarding>
            <DiagnosticExamPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/diagnostic"
        element={
          <ProtectedRoute requireOnboarding>
            <DiagnosticPage />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function AuthenticatedChat() {
  const { isAuthenticated } = useAuth()
  const location = useLocation()
  if (!isAuthenticated) return null
  if (location.pathname.startsWith('/review/session')) return null
  if (location.pathname.startsWith('/onboarding')) return null
  return <ChatAssistantWidget />
}

function FloatingThemeToggle() {
  const location = useLocation()
  if (location.pathname.startsWith('/onboarding')) return null
  return <ThemeToggle />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ProfileProvider>
          <GoogleCalendarProvider>
            <ReviewProvider>
              <AppRoutes />
              <FloatingThemeToggle />
              <AuthenticatedChat />
            </ReviewProvider>
          </GoogleCalendarProvider>
        </ProfileProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
