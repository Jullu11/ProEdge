import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  EliminateChoiceButton,
  QuizItemTools,
} from '../components/QuizItemTools'
import { useReview } from '../context/useReview'
import {
  DIAGNOSTIC_SECTIONS,
  totalDiagnosticQuestions,
  type DiagnosticQuestion,
} from '../data/diagnosticExam'
import {
  buildMiniExamAttempt,
  EMPTY_ITEM_META,
  type ItemMeta,
} from '../lib/reviewAttempts'
import type { ConfidenceLevel } from '../types/review'

type Phase = 'exam' | 'results'

export function DiagnosticExamPage() {
  const navigate = useNavigate()
  const { recordAttempt } = useReview()
  const totalQ = totalDiagnosticQuestions()

  const [phase, setPhase] = useState<Phase>('exam')
  const [sectionIdx, setSectionIdx] = useState(0)
  const [qInSection, setQInSection] = useState(0)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [metaById, setMetaById] = useState<Record<string, ItemMeta>>({})
  const startedAt = useRef(0)

  useEffect(() => {
    startedAt.current = Date.now()
  }, [sectionIdx, qInSection])

  const section = DIAGNOSTIC_SECTIONS[sectionIdx]
  const question: DiagnosticQuestion | undefined =
    section?.questions[qInSection]

  const overallIndex = useMemo(() => {
    let n = 0
    for (let s = 0; s < sectionIdx; s++) {
      n += DIAGNOSTIC_SECTIONS[s].questions.length
    }
    return n + qInSection + 1
  }, [sectionIdx, qInSection])

  const selected = question ? answers[question.id] : undefined
  const itemMeta = question
    ? (metaById[question.id] ?? EMPTY_ITEM_META)
    : EMPTY_ITEM_META

  const patchMeta = (id: string, partial: Partial<ItemMeta>) => {
    setMetaById((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? EMPTY_ITEM_META), ...partial },
    }))
  }

  const captureCurrentTime = (
    id: string,
    current: Record<string, ItemMeta>,
  ) => {
    const elapsed = Date.now() - startedAt.current
    const existing = current[id] ?? EMPTY_ITEM_META
    const next = {
      ...current,
      [id]: { ...existing, timeMs: (existing.timeMs ?? 0) + elapsed },
    }
    startedAt.current = Date.now()
    setMetaById(next)
    return next
  }

  const setChoice = (choiceIndex: number) => {
    if (!question) return
    setAnswers((prev) => ({ ...prev, [question.id]: choiceIndex }))
  }

  const score = useCallback(() => {
    let correct = 0
    for (const sec of DIAGNOSTIC_SECTIONS) {
      for (const q of sec.questions) {
        if (answers[q.id] === q.correctIndex) correct += 1
      }
    }
    return { correct, total: totalQ }
  }, [answers, totalQ])

  const goNext = () => {
    if (!section || !question) return
    const nextMeta = captureCurrentTime(question.id, metaById)
    const lastInSection = qInSection >= section.questions.length - 1
    const lastSection = sectionIdx >= DIAGNOSTIC_SECTIONS.length - 1
    if (!lastInSection) {
      setQInSection((q) => q + 1)
      return
    }
    if (!lastSection) {
      setSectionIdx((s) => s + 1)
      setQInSection(0)
      return
    }
    recordAttempt(buildMiniExamAttempt(answers, nextMeta))
    setPhase('results')
  }

  const goBack = () => {
    if (question) captureCurrentTime(question.id, metaById)
    if (sectionIdx === 0 && qInSection === 0) {
      navigate('/diagnostic')
      return
    }
    if (qInSection > 0) {
      setQInSection((q) => q - 1)
      return
    }
    const prevSec = sectionIdx - 1
    const prevLen = DIAGNOSTIC_SECTIONS[prevSec].questions.length
    setSectionIdx(prevSec)
    setQInSection(prevLen - 1)
  }

  if (phase === 'results') {
    const { correct, total } = score()
    const pct = total ? Math.round((correct / total) * 100) : 0

    return (
      <AppShell active="diagnostic">
        <div className="mx-auto flex max-w-2xl flex-col px-5 py-10 md:px-8 md:py-14">
          <h1 className="onboarding-serif mb-2 text-3xl font-semibold pe-heading md:text-4xl">
            Diagnostic complete
          </h1>
          <p className="mb-8 text-[0.95rem] leading-relaxed pe-muted">
            Full-length structure (four sections) with a couple of practice
            items per section — use this as a pulse check, not a scaled MCAT
            prediction. Original results stay saved for Smart Review.
          </p>

          <section className="mb-8 rounded-2xl pe-card p-8 text-center shadow-[var(--pe-card-shadow)] backdrop-blur-xl md:p-10">
            <p className="text-sm font-semibold uppercase tracking-wide pe-subtle">
              Raw score
            </p>
            <p className="onboarding-serif mt-2 text-5xl font-semibold tabular-nums pe-heading md:text-6xl">
              {correct}
              <span className="text-2xl font-medium pe-subtle"> / {total}</span>
            </p>
            <p className="mt-2 text-sm pe-muted">{pct}% correct</p>
          </section>

          <div className="flex flex-wrap gap-4">
            <button
              type="button"
              onClick={() => navigate('/review')}
              className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm"
            >
              Smart Review
            </button>
            <button
              type="button"
              onClick={() => navigate('/post-questionnaire')}
              className="pe-btn pe-btn-secondary rounded-full px-6 py-2.5 text-sm shadow-sm"
            >
              Enter score (PDF / manual)
            </button>
            <button
              type="button"
              onClick={() => navigate('/study-plan')}
              className="pe-btn pe-btn-secondary rounded-full px-6 py-2.5 text-sm shadow-sm"
            >
              Study plan
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="rounded-full border-2 border-transparent px-6 py-2.5 text-sm font-semibold pe-muted hover:text-[var(--pe-heading)]"
            >
              Dashboard
            </button>
          </div>
        </div>
      </AppShell>
    )
  }

  if (!section || !question) return null

  const canAdvance = selected !== undefined

  return (
    <AppShell active="diagnostic">
      <div className="mx-auto flex max-w-3xl flex-col px-5 pb-40 pt-6 md:px-8 md:pb-16 md:pt-8">
        <header className="mb-6 flex flex-wrap items-center justify-end gap-4">
          <span className="text-sm font-medium tabular-nums pe-muted">
            Question {overallIndex} of {totalQ}
          </span>
        </header>

        <div className="mb-6 h-2 w-full overflow-hidden rounded-full bg-[var(--pe-border)]">
          <div
            className="h-full rounded-full bg-[#5f7f6a] transition-[width] duration-300 ease-out"
            style={{ width: `${(overallIndex / totalQ) * 100}%` }}
            aria-hidden
          />
        </div>

        <p className="mb-1 text-xs font-semibold uppercase tracking-wide pe-subtle">
          Section {sectionIdx + 1} of {DIAGNOSTIC_SECTIONS.length} ·{' '}
          {section.shortName}
        </p>
        <h1 className="onboarding-serif mb-2 text-xl font-semibold leading-snug pe-heading md:text-2xl">
          {section.fullName}
        </h1>
        <p className="mb-8 text-sm pe-muted">
          Question {qInSection + 1} of {section.questions.length} in this
          section
        </p>

        <section className="rounded-2xl pe-card p-6 shadow-[var(--pe-card-shadow)] backdrop-blur-xl md:p-8">
          {question.passage ? (
            <div className="mb-6 rounded-2xl pe-card p-5 text-sm leading-relaxed pe-text backdrop-blur-lg">
              {question.passage}
            </div>
          ) : null}
          <p className="text-base font-medium leading-relaxed pe-heading md:text-[1.05rem]">
            {question.stem}
          </p>
          <ul className="mt-6 flex flex-col gap-3">
            {question.choices.map((c, i) => {
              const on = selected === i
              const eliminated = itemMeta.eliminatedIndexes.includes(i)
              return (
                <li key={i}>
                  <div
                    className={`flex w-full items-center rounded-2xl border-2 px-3 py-2 text-left text-sm font-semibold leading-snug transition-all md:px-4 md:py-3 md:text-[0.95rem] ${
                      on
                        ? 'border-[#5f7f6a] bg-[var(--pe-card-bg-solid)] pe-heading shadow-[0_4px_20px_-8px_rgba(95,127,106,0.3)]'
                        : 'border-[var(--pe-card-border)] bg-[var(--pe-card-bg)] pe-text shadow-sm hover:bg-[var(--pe-card-bg)]'
                    } ${eliminated ? 'opacity-55' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setChoice(i)}
                      className="flex min-w-0 flex-1 items-center px-1 py-2 text-left pe-heading"
                    >
                      <span
                        className={`mr-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs tabular-nums ${
                          on
                            ? 'border-[#4f705c] bg-[var(--pe-btn-primary)] text-[var(--pe-btn-primary-fg)]'
                            : 'border-[var(--pe-border)] bg-[var(--pe-card-bg-solid)] pe-muted'
                        }`}
                      >
                        {String.fromCharCode(65 + i)}
                      </span>
                      <span className={eliminated ? 'line-through' : ''}>
                        {c}
                      </span>
                    </button>
                    <EliminateChoiceButton
                      eliminated={eliminated}
                      onToggle={() => {
                        const set = new Set(itemMeta.eliminatedIndexes)
                        if (set.has(i)) set.delete(i)
                        else set.add(i)
                        patchMeta(question.id, {
                          eliminatedIndexes: [...set].sort(),
                        })
                      }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
          <QuizItemTools
            flagged={itemMeta.flagged}
            confidence={itemMeta.confidence}
            onToggleFlag={() =>
              patchMeta(question.id, { flagged: !itemMeta.flagged })
            }
            onConfidence={(level: ConfidenceLevel | null) =>
              patchMeta(question.id, { confidence: level })
            }
          />
        </section>

        <div className="fixed bottom-[4.75rem] left-0 right-0 z-20 border-t border-[var(--pe-card-border)] bg-[var(--pe-nav-bg)] px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-2xl md:static md:bottom-auto md:mt-10 md:border-0 md:bg-transparent md:p-0 md:pb-0 md:backdrop-blur-none">
          <div className="mx-auto flex max-w-3xl justify-between gap-4">
            <button
              type="button"
              onClick={goBack}
              className="py-2.5 text-sm font-semibold pe-muted hover:text-[var(--pe-heading)]"
            >
              Back
            </button>
            <button
              type="button"
              disabled={!canAdvance}
              onClick={goNext}
              className="pe-btn pe-btn-primary rounded-full px-6 py-2.5 text-sm shadow-sm"
            >
              {sectionIdx === DIAGNOSTIC_SECTIONS.length - 1 &&
              qInSection === section.questions.length - 1
                ? 'Finish'
                : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  )
}
