import type { ConfidenceLevel } from '../types/review'
import { CONFIDENCE_LABELS } from '../types/review'

const LEVELS: ConfidenceLevel[] = ['confident', 'unsure', 'guessed']

export function QuizItemTools({
  flagged,
  confidence,
  onToggleFlag,
  onConfidence,
}: {
  flagged: boolean
  confidence: ConfidenceLevel | null
  onToggleFlag: () => void
  onConfidence: (level: ConfidenceLevel | null) => void
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onToggleFlag}
        aria-pressed={flagged}
        className={`rounded-full border px-3 py-1 text-xs font-semibold ${
          flagged
            ? 'border-[var(--pe-warning-fg)]/40 bg-[var(--pe-warning-bg)] text-[var(--pe-warning-fg)]'
            : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-muted'
        }`}
      >
        {flagged ? 'Flagged' : 'Flag'}
      </button>
      <span className="text-[0.65rem] font-semibold uppercase tracking-wide pe-subtle">
        Confidence
      </span>
      {LEVELS.map((level) => {
        const on = confidence === level
        return (
          <button
            key={level}
            type="button"
            onClick={() => onConfidence(on ? null : level)}
            aria-pressed={on}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              on
                ? 'bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                : 'border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-muted'
            }`}
          >
            {CONFIDENCE_LABELS[level]}
          </button>
        )
      })}
    </div>
  )
}

export function EliminateChoiceButton({
  eliminated,
  onToggle,
}: {
  eliminated: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      aria-pressed={eliminated}
      aria-label={eliminated ? 'Restore choice' : 'Eliminate choice'}
      className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ${
        eliminated
          ? 'bg-[var(--pe-error-bg)] text-[var(--pe-error-fg)]'
          : 'bg-[var(--pe-card-bg-solid)] pe-muted hover:text-[var(--pe-heading)]'
      }`}
    >
      {eliminated ? 'Out' : 'Cross out'}
    </button>
  )
}
