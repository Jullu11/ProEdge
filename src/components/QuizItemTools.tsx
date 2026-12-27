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
            ? 'border-[#c4a882] bg-[#fff7ed] text-[#9a3412]'
            : 'border-[#e8dfd4] bg-white/70 text-[#5c534c]'
        }`}
      >
        {flagged ? 'Flagged' : 'Flag'}
      </button>
      <span className="text-[0.65rem] font-semibold uppercase tracking-wide text-[#9a8b7e]">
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
                ? 'bg-[#5f7f6a] text-white'
                : 'border border-[#e8dfd4] bg-white/70 text-[#5c534c]'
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
          ? 'bg-[#fee2e2] text-[#b91c1c]'
          : 'bg-white/70 text-[#9a8b7e] hover:text-[#5c534c]'
      }`}
    >
      {eliminated ? 'Out' : 'Cross out'}
    </button>
  )
}
