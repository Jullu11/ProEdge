import type { AttemptItem, ConfidenceLevel } from '../types/review'
import { classifyUnderstanding } from './reviewClassify'

export function buildLocalTutorReply(input: {
  item: AttemptItem
  selectedIndex: number | null
  confidence: ConfidenceLevel | null
  reasoning: string
  revealed: boolean
}): string {
  const { item, selectedIndex, confidence, reasoning, revealed } = input
  if (!revealed) {
    if (!reasoning.trim()) {
      return 'Before I explain, write one or two sentences on why you chose that answer. Focus on the concept in this question, not a related topic.'
    }
    return `Thanks. Stay with this item: what in the stem or passage supports your choice? After you submit, we can check whether the reasoning matches the keyed answer.`
  }

  const isCorrect =
    selectedIndex !== null && selectedIndex === item.correctIndex
  const understanding = classifyUnderstanding(isCorrect, confidence)
  const takeaway = `Takeaway: on similar items, name the tested concept (${item.topic}) before comparing choices.`

  if (understanding === 'genuine') {
    return `Your independent answer matches the key, and the confidence fits. ${item.explanation} Follow-up: what trap would have made a nearby choice tempting? ${takeaway}`
  }
  if (understanding === 'lucky_guess') {
    return `You landed on the keyed answer, but the confidence suggests this may be a lucky guess rather than stable mastery. ${item.explanation} Follow-up: restate the rule in your own words without looking at the choices. ${takeaway}`
  }
  if (understanding === 'incorrect_reasoning') {
    return `The selected answer is not the key, and you were confident, so this looks like incorrect reasoning rather than a blank. Step 1: reread the stem. Step 2: identify the concept (${item.topic}). Step 3: ${item.explanation} Follow-up: which phrase in the question rules out your original choice? ${takeaway}`
  }
  return `This looks like a knowledge or application gap. Teach-back in three steps: 1) name the concept (${item.topic}); 2) state the rule in one sentence; 3) apply it to the stem. ${item.explanation} Follow-up: try a one-line explanation of why the keyed choice is better than the runner-up. ${takeaway}`
}
