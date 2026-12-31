import { useTheme, type ThemePreference } from '../context/ThemeProvider'

const OPTIONS: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
]

export function ThemeToggle({
  placement = 'floating',
}: {
  placement?: 'floating' | 'header'
}) {
  const { preference, setPreference } = useTheme()
  const placementClass =
    placement === 'header'
      ? 'pe-theme-selector pe-theme-selector-header'
      : 'pe-theme-selector pe-theme-selector-floating fixed top-3 right-3 z-[10001] sm:top-4 sm:right-6'

  return (
    <div className={placementClass} role="radiogroup" aria-label="Theme">
      {OPTIONS.map((option) => {
        const selected = preference === option.id
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setPreference(option.id)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
