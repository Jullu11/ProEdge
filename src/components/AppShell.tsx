import { useNavigate } from 'react-router-dom'
import type { ReactNode } from 'react'
import { ThemeToggle } from './ThemeToggle'

export type AppNavKey =
  | 'dashboard'
  | 'calendar'
  | 'analytics'
  | 'study-plan'
  | 'journal'
  | 'cars'
  | 'review'
  | 'diagnostic'
  | 'profile'

const NAV_ITEMS: { key: AppNavKey; label: string; path: string }[] = [
  { key: 'dashboard', label: 'Dashboard', path: '/dashboard' },
  { key: 'calendar', label: 'Calendar', path: '/calendar' },
  { key: 'analytics', label: 'AI analytics', path: '/analytics' },
  { key: 'study-plan', label: 'Study plan', path: '/study-plan' },
  { key: 'journal', label: 'Journal', path: '/journal' },
  { key: 'cars', label: 'CARS practice', path: '/practice/cars' },
  { key: 'review', label: 'Smart Review', path: '/review' },
  { key: 'diagnostic', label: 'Retake diagnostic', path: '/diagnostics/test' },
]

const linkClass =
  'rounded-full px-2.5 py-1 text-xs font-medium text-[var(--pe-nav-text)] transition hover:bg-[var(--pe-hover-bg)] sm:px-3'
const activeClass =
  'rounded-full bg-[var(--pe-nav-active-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--pe-nav-active-text)] shadow-sm sm:px-3'

export function AppTopBar({ active }: { active: AppNavKey }) {
  const navigate = useNavigate()

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--pe-nav-border)] bg-[var(--pe-nav-bg)] px-4 py-1 shadow-[var(--pe-card-shadow)] backdrop-blur-2xl sm:px-6">
      <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-1.5 px-2 sm:flex-row sm:justify-between sm:px-0">
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
          <span className="text-base font-bold tracking-tight text-[var(--pe-brand)]">
            ProEdge
          </span>
          <ThemeToggle placement="header" />
        </div>
        <nav
          aria-label="Main"
          className="inline-flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-full border border-[var(--pe-nav-pill-border)] bg-[var(--pe-nav-pill-bg)] p-0.5 shadow-[var(--pe-card-shadow)] backdrop-blur-2xl sm:gap-0.5"
        >
          {NAV_ITEMS.map((item) =>
            item.key === active ? (
              <span key={item.key} className={activeClass}>
                {item.label}
              </span>
            ) : (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.path)}
                className={linkClass}
              >
                {item.label}
              </button>
            ),
          )}
          {active === 'profile' ? (
            <span className={activeClass}>Profile</span>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/profile')}
              className={linkClass}
            >
              Profile
            </button>
          )}
        </nav>
      </div>
    </header>
  )
}

/** Shared page shell: themed mesh + frosted top bar. */
export function AppShell({
  active,
  children,
  className = '',
}: {
  active: AppNavKey
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={`app-shell onboarding-shell min-h-dvh pb-28 sm:pb-24 ${className}`}
    >
      <AppTopBar active={active} />
      {children}
    </div>
  )
}
