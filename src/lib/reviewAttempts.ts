import { CARS_PRACTICE_QUESTIONS } from '../data/carsPracticeQuestions'
import { DIAGNOSTIC_QUESTIONS } from '../data/diagnosticQuestions'
import {
  DIAGNOSTIC_SECTIONS,
  type DiagnosticQuestion as MiniExamQuestion,
} from '../data/diagnosticExam'
import type { CarsPracticeSessionItem } from './carsPracticeSession'
import type { DiagnosticSessionQuestion } from './diagnosticSession'
import { newReviewId } from './reviewIds'
import type {
  AttemptItem,
  ConfidenceLevel,
  PracticeAttempt,
  PracticeSource,
} from '../types/review'
import type {
  DiagnosticQuestionResult,
  DiagnosticSectionKey,
} from '../types/profile'

export type ItemMeta = {
  timeMs: number | null
  flagged: boolean
  eliminatedIndexes: number[]
  confidence: ConfidenceLevel | null
}

export const EMPTY_ITEM_META: ItemMeta = {
  timeMs: null,
  flagged: false,
  eliminatedIndexes: [],
  confidence: null,
}

const SECTION_BY_NUMBER: Record<1 | 2 | 3 | 4, DiagnosticSectionKey> = {
  1: 'chemPhys',
  2: 'cars',
  3: 'bioBiochem',
  4: 'psychSoc',
}

export function sectionKeyFromShort(short: string): DiagnosticSectionKey {
  const s = short.toLowerCase()
  if (s.includes('cars')) return 'cars'
  if (s.includes('bio')) return 'bioBiochem'
  if (s.includes('psych') || s.includes('soc')) return 'psychSoc'
  return 'chemPhys'
}

function metaAt(meta: ItemMeta[] | undefined, i: number): ItemMeta {
  return meta?.[i] ?? EMPTY_ITEM_META
}

export function buildMiniDiagnosticAttempt(
  answers: number[],
  questions: DiagnosticSessionQuestion[],
  meta?: ItemMeta[],
  completedAt = new Date().toISOString(),
): PracticeAttempt {
  const items: AttemptItem[] = questions.map((q, i) => {
    const selectedIndex = answers[i]!
    const m = metaAt(meta, i)
    return {
      id: newReviewId('item'),
      sourceQuestionId: `mini_diagnostic:${q.id}`,
      source: 'mini_diagnostic',
      prompt: q.prompt,
      choices: q.choices,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect: selectedIndex === q.correctIndex,
      explanation: q.explanation,
      sectionKey: SECTION_BY_NUMBER[q.sectionNumber],
      sectionShort: q.sectionShort,
      sectionTitle: q.sectionTitle,
      topic: q.topic,
      timeMs: m.timeMs,
      flagged: m.flagged,
      eliminatedIndexes: m.eliminatedIndexes,
      confidence: m.confidence,
    }
  })
  return summarizeAttempt('mini_diagnostic', items, completedAt)
}

export function buildCarsAttempt(
  answers: number[],
  questions: CarsPracticeSessionItem[],
  meta?: ItemMeta[],
  completedAt = new Date().toISOString(),
): PracticeAttempt {
  const items: AttemptItem[] = questions.map((q, i) => {
    const selectedIndex = answers[i]!
    const m = metaAt(meta, i)
    return {
      id: newReviewId('item'),
      sourceQuestionId: `cars_practice:${q.id}`,
      source: 'cars_practice',
      prompt: q.stem,
      passage: q.passage,
      choices: q.choices,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect: selectedIndex === q.correctIndex,
      explanation: q.explanation,
      sectionKey: 'cars',
      sectionShort: 'CARS',
      sectionTitle: 'Critical Analysis & Reasoning Skills',
      topic: q.topic,
      timeMs: m.timeMs,
      flagged: m.flagged,
      eliminatedIndexes: m.eliminatedIndexes,
      confidence: m.confidence,
    }
  })
  return summarizeAttempt('cars_practice', items, completedAt)
}

export function buildMiniExamAttempt(
  answers: Record<string, number>,
  metaById?: Record<string, ItemMeta>,
  completedAt = new Date().toISOString(),
): PracticeAttempt {
  const items: AttemptItem[] = []
  for (const section of DIAGNOSTIC_SECTIONS) {
    for (const q of section.questions) {
      const selectedIndex = answers[q.id]
      if (selectedIndex === undefined) continue
      const m = metaById?.[q.id] ?? EMPTY_ITEM_META
      const choices = [...q.choices] as [string, string, string, string]
      items.push({
        id: newReviewId('item'),
        sourceQuestionId: `mini_exam:${q.id}`,
        source: 'mini_exam',
        prompt: q.stem,
        passage: q.passage,
        choices,
        selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect: selectedIndex === q.correctIndex,
        explanation: q.explanation,
        sectionKey: sectionKeyFromShort(section.shortName),
        sectionShort: section.shortName,
        sectionTitle: section.fullName,
        topic: q.topic,
        timeMs: m.timeMs,
        flagged: m.flagged,
        eliminatedIndexes: m.eliminatedIndexes,
        confidence: m.confidence,
      })
    }
  }
  return summarizeAttempt('mini_exam', items, completedAt)
}

export function migrateLegacyDiagnostic(
  results: DiagnosticQuestionResult[],
  completedAt: string,
): PracticeAttempt {
  const items: AttemptItem[] = results.map((r, i) => {
    const bank = DIAGNOSTIC_QUESTIONS.find((q) => q.prompt === r.prompt)
    return {
      id: newReviewId('item'),
      sourceQuestionId: bank
        ? `mini_diagnostic:${bank.id}`
        : `mini_diagnostic:legacy-${i + 1}`,
      source: 'mini_diagnostic',
      prompt: r.prompt,
      choices: r.choices,
      selectedIndex: r.selectedIndex,
      correctIndex: r.correctIndex,
      isCorrect: r.isCorrect,
      explanation: r.explanation,
      sectionKey: sectionKeyFromShort(r.sectionShort),
      sectionShort: r.sectionShort,
      sectionTitle: r.sectionTitle,
      topic: bank?.topic ?? r.sectionShort,
      timeMs: null,
      flagged: false,
      eliminatedIndexes: [],
      confidence: null,
    }
  })
  return summarizeAttempt('mini_diagnostic', items, completedAt)
}

function summarizeAttempt(
  source: PracticeSource,
  items: AttemptItem[],
  completedAt: string,
): PracticeAttempt {
  return {
    id: newReviewId('attempt'),
    source,
    completedAt,
    overallCorrect: items.filter((it) => it.isCorrect).length,
    overallTotal: items.length,
    items,
  }
}

export function latestItemsByQuestion(
  attempts: PracticeAttempt[],
): AttemptItem[] {
  const map = new Map<string, AttemptItem>()
  const sorted = [...attempts].sort((a, b) =>
    a.completedAt.localeCompare(b.completedAt),
  )
  for (const attempt of sorted) {
    for (const item of attempt.items) {
      map.set(item.sourceQuestionId, item)
    }
  }
  return [...map.values()]
}

export function findBankTopic(sourceQuestionId: string): string | null {
  if (sourceQuestionId.startsWith('mini_diagnostic:')) {
    const id = Number(sourceQuestionId.split(':')[1])
    return DIAGNOSTIC_QUESTIONS.find((q) => q.id === id)?.topic ?? null
  }
  if (sourceQuestionId.startsWith('cars_practice:')) {
    const id = Number(sourceQuestionId.split(':')[1])
    return CARS_PRACTICE_QUESTIONS.find((q) => q.id === id)?.topic ?? null
  }
  if (sourceQuestionId.startsWith('mini_exam:')) {
    const id = sourceQuestionId.split(':')[1]
    for (const section of DIAGNOSTIC_SECTIONS) {
      const q = section.questions.find(
        (item: MiniExamQuestion) => item.id === id,
      )
      if (q) return q.topic
    }
  }
  return null
}
