import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  EliminateChoiceButton,
  QuizItemTools,
} from '../components/QuizItemTools'
import { useProfile } from '../context/useProfile'
import { useReview } from '../context/useReview'
import { buildDiagnosticSummary } from '../lib/diagnosticSummary'
import { createDiagnosticSession } from '../lib/diagnosticSession'
import { DIAGNOSTIC_TOTAL } from '../data/diagnosticQuestions'
import { saveDiagnosticScores } from '../lib/api'
import {
  buildMiniDiagnosticAttempt,
  EMPTY_ITEM_META,
} from '../lib/reviewAttempts'
import { useQuizItemMeta } from '../lib/useQuizItemMeta'

export function DiagnosticTestPage() {
  const navigate = useNavigate()
  const { setProfile } = useProfile()
  const { recordAttempt } = useReview()
  const [session] = useState(() => createDiagnosticSession())
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    Array.from({ length: DIAGNOSTIC_TOTAL }, () => null),
  )
  const quizMeta = useQuizItemMeta(DIAGNOSTIC_TOTAL)

  const q = session[index]
  const selected = answers[index]
  const itemMeta = quizMeta.meta[index] ?? EMPTY_ITEM_META
  const progressPct = ((index + 1) / DIAGNOSTIC_TOTAL) * 100
  const isLast = index === DIAGNOSTIC_TOTAL - 1

  const canNext = selected !== null

  const setChoice = (choiceIndex: number) => {
    setAnswers((prev) => {
      const next = [...prev]
      next[index] = choiceIndex
      return next
    })
  }

  const goNext = () => {
    if (!canNext) return
    const meta = quizMeta.captureTime(index)
    if (isLast) {
      const summary = buildDiagnosticSummary(answers as number[], session)
      setProfile((prev) => ({
        diagnosticSummary: summary,
        studyDayTodos: prev.studyDayTodos.filter(
          (t) =>
            t.fillSource !== 'diagnostic' && t.fillSource !== 'questionnaire',
        ),
      }))

      saveDiagnosticScores(summary).catch((err) =>
        console.warn('[ProEdge] Failed to save diagnostic scores:', err),
      )

      recordAttempt(
        buildMiniDiagnosticAttempt(answers as number[], session, meta),
      )

      navigate('/dashboard', { replace: true })
      return
    }
    setIndex((i) => i + 1)
    quizMeta.markVisit()
  }

  const goBack = () => {
    quizMeta.captureTime(index)
    if (index === 0) navigate(-1)
    else {
      setIndex((i) => i - 1)
      quizMeta.markVisit()
    }
  }

  return (
    <AppShell active="diagnostic">
      <div className="mx-auto max-w-3xl px-4 py-3 sm:px-8">
        <div className="flex items-center justify-end gap-4">
          <span className="text-sm font-medium pe-muted">
            Question {index + 1} of {DIAGNOSTIC_TOTAL}
          </span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--pe-card-bg)]">
          <div
            className="h-full rounded-full bg-[#5f7f6a] transition-[width] duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      <main className="mx-auto max-w-3xl px-4 py-6 pb-40 sm:px-8 sm:py-8 sm:pb-32">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] pe-subtle">
          Section {q.sectionNumber} of 4 · {q.sectionShort}
        </p>
        <h1 className="onboarding-serif mt-2 text-2xl font-semibold leading-tight tracking-tight pe-heading sm:text-[1.65rem]">
          {q.sectionTitle}
        </h1>
        <p className="mt-2 text-sm pe-muted">
          Question {q.questionInSection} of {q.sectionQuestionCount} in this
          section
        </p>

        <div className="mt-8 rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl sm:p-8">
          <p className="text-[0.95rem] leading-relaxed pe-text sm:text-base">
            {q.prompt}
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {q.choices.map((label, i) => {
              const isOn = selected === i
              const eliminated = itemMeta.eliminatedIndexes.includes(i)
              return (
                <div
                  key={i}
                  className={`flex w-full items-start gap-2 rounded-xl border px-3 py-2 transition sm:gap-3 ${
                    isOn
                      ? 'border-[#5f7f6a] bg-[var(--pe-card-bg-solid)] ring-1 ring-[#5f7f6a]/35'
                      : 'border-[var(--pe-card-border)] bg-[var(--pe-card-bg)] hover:bg-[var(--pe-nav-bg)]'
                  } ${eliminated ? 'opacity-55' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => setChoice(i)}
                    className="flex min-w-0 flex-1 items-start gap-3 px-1 py-1.5 text-left text-sm leading-snug pe-heading sm:gap-4"
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                        isOn
                          ? 'border-[#4f705c] bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                          : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-muted'
                      }`}
                    >
                      {(['A', 'B', 'C', 'D'] as const)[i]}
                    </span>
                    <span
                      className={`pt-1 pe-heading ${eliminated ? 'line-through' : ''}`}
                    >
                      {label}
                    </span>
                  </button>
                  <EliminateChoiceButton
                    eliminated={eliminated}
                    onToggle={() => quizMeta.toggleEliminate(index, i)}
                  />
                </div>
              )
            })}
          </div>
          <QuizItemTools
            flagged={itemMeta.flagged}
            confidence={itemMeta.confidence}
            onToggleFlag={() => quizMeta.toggleFlag(index)}
            onConfidence={(level) => quizMeta.setConfidence(index, level)}
          />
        </div>
      </main>

      <footer className="fixed bottom-[4.75rem] left-0 right-0 z-20 border-t border-[var(--pe-card-border)] bg-[var(--pe-nav-bg)] px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-2xl sm:bottom-0 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={goBack}
            className="py-2 text-sm font-semibold pe-muted hover:text-[var(--pe-heading)]"
          >
            Back
          </button>
          <button
            type="button"
            disabled={!canNext}
            onClick={goNext}
            className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm shadow-sm"
          >
            {isLast ? 'View dashboard' : 'Next'}
          </button>
        </div>
      </footer>
    </AppShell>
  )
}
