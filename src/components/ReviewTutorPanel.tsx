import { useState } from 'react'
import type { AttemptItem, ConfidenceLevel } from '../types/review'
import { isBackendApiEnabled, requestReviewTutor } from '../lib/api'
import { buildLocalTutorReply } from '../lib/reviewTutorFallback'

type Turn = { role: 'user' | 'assistant'; content: string }

export function ReviewTutorPanel({
  item,
  selectedIndex,
  confidence,
  reasoning,
  revealed,
}: {
  item: AttemptItem
  selectedIndex: number | null
  confidence: ConfidenceLevel | null
  reasoning: string
  revealed: boolean
}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ask = async (userText: string) => {
    const nextTurns: Turn[] = [...turns, { role: 'user', content: userText }]
    setTurns(nextTurns)
    setLoading(true)
    setError(null)
    try {
      let reply: string
      if (isBackendApiEnabled()) {
        reply = await requestReviewTutor({
          sourceQuestionId: item.sourceQuestionId,
          prompt: item.prompt,
          passage: item.passage,
          choices: [...item.choices],
          selectedIndex,
          correctIndex: item.correctIndex,
          explanation: revealed ? item.explanation : '',
          topic: item.topic,
          confidence,
          reasoning,
          revealed,
          messages: nextTurns,
        })
      } else {
        reply = buildLocalTutorReply({
          item,
          selectedIndex,
          confidence,
          reasoning: reasoning || userText,
          revealed,
        })
      }
      setTurns([...nextTurns, { role: 'assistant', content: reply }])
    } catch (err) {
      const fallback = buildLocalTutorReply({
        item,
        selectedIndex,
        confidence,
        reasoning: reasoning || userText,
        revealed,
      })
      setTurns([...nextTurns, { role: 'assistant', content: fallback }])
      setError(
        err instanceof Error
          ? `${err.message}. Showing a local tutor reply instead.`
          : 'Tutor unavailable. Showing a local reply instead.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="mt-5 rounded-2xl border border-[var(--pe-border)] bg-[var(--pe-panel-bg)] p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold pe-heading">AI review tutor</h2>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v)
            if (!open && turns.length === 0) {
              void ask(
                revealed
                  ? 'Help me understand this item without drifting to unrelated topics.'
                  : 'Ask me for my reasoning before explaining the answer.',
              )
            }
          }}
          className="text-xs font-semibold pe-accent-text hover:underline"
        >
          {open ? 'Hide tutor' : 'Open tutor'}
        </button>
      </div>
      {open ? (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-relaxed pe-muted">
            Uses this ProEdge item and your own notes only. It will ask for
            reasoning before teaching.
          </p>
          <div
            className="max-h-56 space-y-2 overflow-y-auto"
            aria-live="polite"
          >
            {turns.map((turn, i) => (
              <p
                key={`${turn.role}-${i}`}
                className={`rounded-xl px-3 py-2 text-sm leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                    : 'bg-[var(--pe-card-bg-solid)] pe-text'
                }`}
              >
                {turn.content}
              </p>
            ))}
            {loading ? (
              <p className="text-xs italic pe-subtle">Tutor is thinking…</p>
            ) : null}
            {error ? (
              <p className="text-xs text-[var(--pe-error-fg)]" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <div className="flex gap-2">
            <label className="sr-only" htmlFor="review-tutor-input">
              Message the review tutor
            </label>
            <input
              id="review-tutor-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] px-3 py-2 text-sm"
              placeholder="Explain your reasoning…"
            />
            <button
              type="button"
              disabled={loading || !input.trim()}
              onClick={() => {
                const text = input.trim()
                setInput('')
                void ask(text)
              }}
              className="pe-btn pe-btn-primary rounded-full px-4 py-2 text-xs"
            >
              Send
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
