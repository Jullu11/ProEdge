import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import {
  EliminateChoiceButton,
  QuizItemTools,
} from '../components/QuizItemTools'
import { useReview } from '../context/useReview'
import { CARS_PRACTICE_TOTAL } from '../data/carsPracticeQuestions'
import { createCarsPracticeSession } from '../lib/carsPracticeSession'
import { buildCarsAttempt, EMPTY_ITEM_META } from '../lib/reviewAttempts'
import { useQuizItemMeta } from '../lib/useQuizItemMeta'

const LETTERS = ['A', 'B', 'C', 'D'] as const

export function CarsPracticePage() {
  const navigate = useNavigate()
  const { recordAttempt } = useReview()
  const [session] = useState(() => createCarsPracticeSession())
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    Array.from({ length: CARS_PRACTICE_TOTAL }, () => null),
  )
  const [done, setDone] = useState(false)
  const quizMeta = useQuizItemMeta(CARS_PRACTICE_TOTAL)

  const q = session[index]
  const selected = answers[index]
  const itemMeta = quizMeta.meta[index] ?? EMPTY_ITEM_META
  const progressPct = ((index + 1) / CARS_PRACTICE_TOTAL) * 100
  const isLast = index === CARS_PRACTICE_TOTAL - 1
  const canNext = selected !== null

  const correctCount = done
    ? answers.reduce<number>(
        (n, a, i) => n + (a !== null && a === session[i]!.correctIndex ? 1 : 0),
        0,
      )
    : 0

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
      recordAttempt(buildCarsAttempt(answers as number[], session, meta))
      setDone(true)
      return
    }
    setIndex((i) => i + 1)
    quizMeta.markVisit()
  }

  const goBack = () => {
    if (done) {
      setDone(false)
      setIndex(CARS_PRACTICE_TOTAL - 1)
      quizMeta.markVisit()
      return
    }
    quizMeta.captureTime(index)
    if (index === 0) navigate(-1)
    else {
      setIndex((i) => i - 1)
      quizMeta.markVisit()
    }
  }

  if (done) {
    return (
      <AppShell active="cars">
        <main className="mx-auto max-w-3xl px-4 py-10 pb-28 sm:px-8">
          <h1 className="onboarding-serif text-2xl font-semibold text-[#1a1816]">
            CARS practice — results
          </h1>
          <p className="mt-2 text-sm text-[#7a6e66]">
            You got{' '}
            <span className="font-semibold text-[#2c2825]">
              {correctCount} / {CARS_PRACTICE_TOTAL}
            </span>{' '}
            correct. Original results stay saved for Smart Review.
          </p>
          <ul className="mt-8 space-y-6">
            {session.map((item, i) => {
              const a = answers[i]
              const ok = a !== null && a === item.correctIndex
              return (
                <li
                  key={i}
                  className="rounded-2xl border border-[#e8dfd4] bg-white/95 p-5 sm:p-6"
                >
                  <p className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-[#9a8b7e]">
                    Question {i + 1}{' '}
                    <span
                      className={
                        ok ? 'text-[#166534]' : 'text-[#b91c1c]'
                      }
                    >
                      {ok ? '· Correct' : '· Incorrect'}
                    </span>
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-[#5c534c]">
                    {item.passage}
                  </p>
                  <p className="mt-3 text-[0.95rem] font-medium text-[#2c2825]">
                    {item.stem}
                  </p>
                  <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-[#9a8b7e]">
                    Explanation
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-[#3d3835]">
                    {item.explanation}
                  </p>
                </li>
              )
            })}
          </ul>
          <div className="mt-10 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => navigate('/review')}
              className="rounded-full bg-[#5f7f6a] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#536b5d]"
            >
              Smart Review
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="rounded-full border border-[#e8dfd4] bg-white/90 px-6 py-2.5 text-sm font-semibold text-[#4a423c]"
            >
              Back to dashboard
            </button>
          </div>
        </main>
      </AppShell>
    )
  }

  return (
    <AppShell active="cars">
      <header className="border-b border-[#e8dfd4]/90 bg-[#fdf9f3]/95 px-4 py-4 backdrop-blur-sm sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <Link
            to="/dashboard"
            className="text-sm font-semibold text-[#5f7f6a] no-underline hover:text-[#2c2825]"
          >
            ← Dashboard
          </Link>
          <span className="text-sm font-medium text-[#7a6e66]">
            CARS {index + 1} / {CARS_PRACTICE_TOTAL}
          </span>
        </div>
        <div className="mx-auto mt-3 h-1 max-w-3xl overflow-hidden rounded-full bg-[#e8dfd4]">
          <div
            className="h-full rounded-full bg-[#5f7f6a] transition-[width] duration-300 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 pb-28 sm:px-8 sm:py-10 sm:pb-32">
        <p className="text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-[#9a8b7e]">
          Critical Analysis &amp; Reasoning Skills
        </p>
        <h1 className="onboarding-serif mt-2 text-xl font-semibold leading-tight tracking-tight text-[#1a1816] sm:text-2xl">
          Read the passage, then answer
        </h1>

        <div className="mt-8 rounded-[1.35rem] border border-white/80 bg-white p-6 shadow-[0_16px_48px_-20px_rgba(90,70,55,0.18)] sm:p-8">
          <p className="text-sm leading-relaxed text-[#3d3835] sm:text-[0.95rem]">
            {q.passage}
          </p>
          <p className="mt-6 text-[0.95rem] font-medium leading-relaxed text-[#2c2825] sm:text-base">
            {q.stem}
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
                      ? 'border-[#5f7f6a] bg-[#f0f6f2] ring-1 ring-[#5f7f6a]/35'
                      : 'border-[#e0d6cc] bg-[#faf9f7] hover:border-[#c9bfb4]'
                  } ${eliminated ? 'opacity-55' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() => setChoice(i)}
                    className="flex min-w-0 flex-1 items-start gap-3 px-1 py-1.5 text-left text-sm leading-snug sm:gap-4"
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                        isOn
                          ? 'border-[#5f7f6a] bg-[#5f7f6a] text-white'
                          : 'border-[#c9bfb4] bg-white text-[#5c534c]'
                      }`}
                    >
                      {LETTERS[i]}
                    </span>
                    <span
                      className={`pt-1 text-[#2c2825] ${eliminated ? 'line-through' : ''}`}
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

      <footer className="fixed bottom-[4.75rem] left-0 right-0 z-20 border-t border-[#e8dfd4]/80 bg-[#fdf9f3]/92 px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-md sm:bottom-0 sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={goBack}
            className="py-2 text-sm font-semibold text-[#5c534c] hover:text-[#2c2825]"
          >
            Back
          </button>
          <button
            type="button"
            disabled={!canNext}
            onClick={goNext}
            className="rounded-full bg-[#5f7f6a] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#536b5d] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isLast ? 'See results' : 'Next'}
          </button>
        </div>
      </footer>
    </AppShell>
  )
}
