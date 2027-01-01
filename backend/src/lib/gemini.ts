import { GoogleGenerativeAI } from '@google/generative-ai'
import { config } from '../config'
import { UserProfile, StudyPlan, StudyPlanWeek } from '../types'

const genAI = new GoogleGenerativeAI(config.gemini.apiKey)

/** https://ai.google.dev/gemini-api/docs/models/gemini */
const GEMINI_MODEL = 'gemini-3.5-flash-lite'

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function geminiStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = (err as { status?: unknown }).status
    return typeof status === 'number' ? status : undefined
  }
  return undefined
}

async function withGeminiRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      const status = geminiStatus(err)
      if (status !== 503 && status !== 429) throw err
      await sleep(400 * (i + 1))
    }
  }
  throw lastError
}

export type ChatRole = 'user' | 'assistant'

export type ChatTurn = {
  role: ChatRole
  content: string
}

export type CalendarAvailabilityPrompt = {
  connected?: boolean
  hoursPerDay?: number
  days?: Array<{
    date?: string
    usableHours?: number
    freeHours?: number
    canStudy?: boolean
    busy?: Array<{ title?: string; startLabel?: string; endLabel?: string }>
    freeWindows?: Array<{ startLabel?: string; endLabel?: string; hours?: number }>
    studyWindows?: Array<{ startLabel?: string; endLabel?: string; hours?: number }>
  }>
}

function calendarAvailabilityBlock(availability?: CalendarAvailabilityPrompt | null): string {
  if (!availability?.connected || !Array.isArray(availability.days) || availability.days.length === 0) {
    return 'Google Calendar is not connected. Use the listed study days and hours per day only.'
  }
  const lines = availability.days.slice(0, 42).map((day) => {
    const busy = (day.busy ?? [])
      .map((b) => `${b.startLabel ?? ''}–${b.endLabel ?? ''} ${b.title ?? 'Busy'}`.trim())
      .join('; ') || 'none'
    const free = (day.freeWindows ?? [])
      .map((w) => `${w.startLabel ?? ''}–${w.endLabel ?? ''} (${w.hours ?? 0}h)`)
      .join(', ') || 'none'
    const study = (day.studyWindows ?? [])
      .map((w) => `${w.startLabel ?? ''}–${w.endLabel ?? ''} (${w.hours ?? 0}h)`)
      .join(', ') || 'none'
    const action = day.canStudy
      ? `plan at most ${day.usableHours ?? 0}h`
      : 'skip heavy study'
    return `${day.date}: ${day.usableHours ?? 0}h usable / ${day.freeHours ?? 0}h free. Busy: ${busy}. Free: ${free}. Study windows (capped): ${study}. ${action}.`
  })
  return [
    'GOOGLE CALENDAR AVAILABILITY (local time). Place study work only in the capped study windows and never over busy blocks.',
    'Cap each day at usable hours even when free windows are longer.',
    ...lines,
  ].join('\n')
}

function buildStudyPlanPrompt(
  profile: UserProfile,
  availability?: CalendarAvailabilityPrompt | null,
): string {
  const today = new Date()
  const examDate = new Date(profile.examDate)
  const weeksUntilExam = Math.max(
    1,
    Math.round((examDate.getTime() - today.getTime()) / (7 * 24 * 60 * 60 * 1000))
  )
  const baselineKnown =
    profile.baselineUnknown !== true &&
    profile.baselineScore != null &&
    Number.isFinite(profile.baselineScore)
  const scoreGap = baselineKnown
    ? profile.targetScore - (profile.baselineScore as number)
    : null
  const studyDayNames = profile.studyDays
    .map((d) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d])
    .join(', ')
  const baselineLine = baselineKnown
    ? `${profile.baselineScore}/528`
    : 'Unknown — recommend a diagnostic before setting a numeric baseline'
  const gapLine = scoreGap == null ? 'Unknown until a baseline or diagnostic is available' : `${scoreGap} points`
  const progression = baselineKnown
    ? `{ "week": 4, "targetScore": ${(profile.baselineScore as number) + Math.round((scoreGap as number) * 0.25)} },
    { "week": 8, "targetScore": ${(profile.baselineScore as number) + Math.round((scoreGap as number) * 0.5)} }`
    : `{ "week": 4, "targetScore": null },
    { "week": 8, "targetScore": null }`

  return `You are an expert MCAT tutor with 10+ years of experience. Generate a detailed, personalized MCAT study plan.

STUDENT PROFILE:
- Name: ${profile.name}
- Study Status: ${profile.studyStatus.replace(/_/g, ' ')}
- Hours Available Per Day: ${profile.hoursPerDay}
- Study Load Type: ${profile.studyLoad.replace(/_/g, ' ')}
- Target MCAT Score: ${profile.targetScore}/528
- Current Baseline Score: ${baselineLine}
- Score Gap to Close: ${gapLine}
- MCAT Exam Date: ${profile.examDate}
- Weeks Until Exam: ${weeksUntilExam}
- Available Study Days: ${studyDayNames}
- Preferred study window: ${profile.preferredStudyStartMin ?? 8 * 60}–${profile.preferredStudyEndMin ?? 22 * 60} minutes from midnight
- Study Resources: ${profile.resources.length > 0 ? profile.resources.join(', ') : 'None chosen yet'}
- Anki Decks: ${profile.ankiDecks.length > 0 ? profile.ankiDecks.join(', ') : 'None'}
- Weak Sections: ${profile.weakSections.length > 0 ? profile.weakSections.join(', ') : 'Unknown — recommend a diagnostic'}

${calendarAvailabilityBlock(availability)}

MCAT SECTIONS (for reference):
1. Chemical and Physical Foundations (Chem/Phys) — 118-132 points
2. Critical Analysis and Reasoning Skills (CARS) — 118-132 points
3. Biological and Biochemical Foundations (Bio/Biochem) — 118-132 points
4. Psychological, Social, and Biological Foundations (Psych/Soc) — 118-132 points

Generate a compact ${weeksUntilExam}-week study plan. Respond ONLY with valid JSON matching this exact structure:
{
  "totalWeeks": ${weeksUntilExam},
  "phaseBreakdown": [
    { "phase": "Content Review", "weeks": "1-X", "goal": "..." },
    { "phase": "Practice & Application", "weeks": "X-Y", "goal": "..." },
    { "phase": "Full-Length Testing", "weeks": "Y-Z", "goal": "..." }
  ],
  "weeks": [
    {
      "weekNumber": 1,
      "phase": "Content Review",
      "theme": "Biology Cell Structure & Biochemistry",
      "focusSections": ["Bio/Biochem"],
      "dailySchedule": {
        "monday": [
          { "resource": "Kaplan", "section": "Bio/Biochem", "durationMins": 90, "topic": "Cell Biology: Eukaryotic Cell Structure" },
          { "resource": "Anki", "section": "Bio/Biochem", "durationMins": 30, "topic": "Cell biology flashcards" }
        ]
      },
      "weeklyGoals": ["Complete Kaplan Bio chapter 1-3", "Review 200 Anki cards"],
      "ankiTarget": 200
    }
  ],
  "milestones": [
    { "week": 4, "milestone": "Complete Bio/Biochem content review" }
  ],
  "studyTips": [
    "Focus extra 20% of time on your weak section: ${profile.weakSections[0] ?? 'CARS'}"
  ],
  "scoreProgressionTargets": [
    ${progression}
  ]
}

Rules:
- Include every week from 1 to ${weeksUntilExam} in "weeks"
- Only include study days: ${studyDayNames || 'the listed study days'}
- Keep every study task inside the preferred window ${profile.preferredStudyStartMin ?? 8 * 60}-${profile.preferredStudyEndMin ?? 22 * 60} minutes from midnight
- Allocate max ${profile.hoursPerDay} hours/day; daily durationMins must sum to at most ${Math.round(profile.hoursPerDay * 60)}
- Use at most 2 tasks per study day and keep every topic, goal, and tip under 70 characters
- Keep weeklyGoals to 2 short items
- Do not put quotation marks inside string values
- If Google Calendar availability is present, schedule around busy blocks and cap each date by its usable hours
- Prefer task text that names a free window when calendar data is present, e.g. "6:30-8:00pm CARS passages"
- Prioritize weak sections: ${profile.weakSections.length > 0 ? profile.weakSections.join(', ') : 'unknown until a diagnostic; do not invent weaknesses'}
- Use only the student's available resources: ${profile.resources.length > 0 ? profile.resources.join(', ') : 'none chosen yet; use generic practice questions and do not name Kaplan, UWorld, or other brands'}
- ${profile.ankiDecks.length > 0 ? `Use these Anki decks only: ${profile.ankiDecks.join(', ')}` : 'The student does not use Anki. Do not include Anki tasks, goals, or card counts. Set ankiTarget to 0.'}
- If baseline is unknown, do not invent a numeric baseline or score gap
- CARS cannot be crammed — spread it throughout all weeks
- Include full-length practice tests every 2-3 weeks in the schedule
- Respond with ONLY the JSON object, no markdown, no explanation`
}

const WEEKDAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const

const BRANDED_RESOURCES = [
  'kaplan',
  'uworld',
  'princeton',
  'blueprint',
  'examkrackers',
  'anki',
  'anking',
  'jacksparrow',
]

function mentionsAnki(value: string): boolean {
  return /\banki\b/i.test(value)
}

function weekdayCapsFromAvailability(
  availability: CalendarAvailabilityPrompt | null | undefined,
  hoursPerDay: number,
): Partial<Record<(typeof WEEKDAY_KEYS)[number], number>> {
  const caps: Partial<Record<(typeof WEEKDAY_KEYS)[number], number>> = {}
  if (!availability?.connected || !Array.isArray(availability.days)) return caps
  for (const day of availability.days) {
    if (!day.date) continue
    const parsed = new Date(`${day.date}T12:00:00`)
    if (Number.isNaN(parsed.getTime())) continue
    const key = WEEKDAY_KEYS[parsed.getDay()]
    const usable = Math.max(0, Number(day.usableHours ?? hoursPerDay) || 0)
    const mins = Math.round(Math.min(hoursPerDay, usable) * 60)
    caps[key] = caps[key] == null ? mins : Math.min(caps[key] as number, mins)
  }
  return caps
}

function sanitizeStudyPlan(
  plan: StudyPlan,
  profile: UserProfile,
  availability?: CalendarAvailabilityPrompt | null,
): StudyPlan {
  const allowedDays = new Set(
    (profile.studyDays.length > 0 ? profile.studyDays : [1, 2, 3, 4, 5]).map(
      (d) => WEEKDAY_KEYS[d],
    ),
  )
  const allowAnki = profile.ankiDecks.length > 0
  const allowedResources = profile.resources.map((r) => r.toLowerCase())
  const weekdayCaps = weekdayCapsFromAvailability(availability, profile.hoursPerDay)
  const defaultMaxMins = Math.max(30, Math.round(profile.hoursPerDay * 60))

  const weeks = plan.weeks.map((week) => {
    const dailySchedule: StudyPlanWeek['dailySchedule'] = {}
    for (const [day, tasks] of Object.entries(week.dailySchedule ?? {})) {
      const key = day.toLowerCase()
      if (!allowedDays.has(key as (typeof WEEKDAY_KEYS)[number])) continue
      const cleaned = (tasks ?? [])
        .filter((task) => allowAnki || (!mentionsAnki(task.resource) && !mentionsAnki(task.topic)))
        .map((task) => {
          const resource = String(task.resource ?? '')
          const branded = BRANDED_RESOURCES.some((name) =>
            resource.toLowerCase().includes(name),
          )
          const allowed =
            allowedResources.length === 0
              ? /practice|diagnostic|review|cars|questions/i.test(resource)
              : allowedResources.some((name) => resource.toLowerCase().includes(name)) ||
                /practice|diagnostic|review|cars/i.test(resource)
          return {
            ...task,
            resource: allowed ? resource : 'Practice questions',
            durationMins: Math.max(15, Number(task.durationMins) || 30),
          }
        })
      const maxMins = Math.max(
        0,
        weekdayCaps[key as (typeof WEEKDAY_KEYS)[number]] ?? defaultMaxMins,
      )
      let used = 0
      dailySchedule[key] = cleaned.filter((task) => {
        if (maxMins < 15 || used + task.durationMins > maxMins) return false
        used += task.durationMins
        return true
      })
    }
    return {
      ...week,
      dailySchedule,
      weeklyGoals: (week.weeklyGoals ?? []).filter(
        (goal) => allowAnki || !mentionsAnki(goal),
      ),
      ankiTarget: allowAnki ? week.ankiTarget : 0,
    }
  })

  return {
    ...plan,
    weeks,
    studyTips: (plan.studyTips ?? []).filter((tip) => allowAnki || !mentionsAnki(tip)),
    scoreProgressionTargets:
      profile.baselineUnknown || profile.baselineScore == null
        ? []
        : plan.scoreProgressionTargets,
  }
}

function parseStudyPlanJson(raw: string): StudyPlan {
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  const slice = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned
  const parsed = JSON.parse(slice) as StudyPlan
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.weeks)) {
    throw new Error('Gemini returned an incomplete study plan')
  }
  return parsed
}

export async function generateStudyPlan(
  profile: UserProfile,
  availability?: CalendarAvailabilityPrompt | null,
): Promise<StudyPlan> {
  const model = genAI.getGenerativeModel({
    model: GEMINI_MODEL,
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.4,
      maxOutputTokens: 16_384,
    },
  })

  const prompt = buildStudyPlanPrompt(profile, availability)
  let lastError: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await withGeminiRetry(() => model.generateContent(prompt))
      const text = result.response.text()
      if (!text?.trim()) throw new Error('Empty reply from Gemini')
      return sanitizeStudyPlan(parseStudyPlanJson(text), profile, availability)
    } catch (err) {
      lastError = err
      if (!(err instanceof SyntaxError) && !(err instanceof Error && /incomplete study plan|Empty reply/i.test(err.message))) {
        throw err
      }
    }
  }
  throw lastError
}

export async function generateStudyTip(
  weakSection: string,
  recentProgress: string
): Promise<string> {
  const model = genAI.getGenerativeModel({ model: GEMINI_MODEL })

  const prompt = `You are an MCAT tutor. Give one concise, actionable study tip (2-3 sentences) for a student struggling with ${weakSection}. Their recent progress: ${recentProgress}. Be specific and practical.`

  const result = await withGeminiRetry(() => model.generateContent(prompt))
  return result.response.text().trim()
}

export type ReviewTutorInput = {
  sourceQuestionId: string
  prompt: string
  passage?: string
  choices: string[]
  selectedIndex: number | null
  correctIndex: number
  explanation: string
  topic: string
  confidence: string | null
  reasoning: string
  revealed: boolean
  messages: ChatTurn[]
}

export async function generateReviewTutorReply(
  input: ReviewTutorInput,
): Promise<string> {
  const last = input.messages[input.messages.length - 1]
  if (!last || last.role !== 'user') {
    throw new Error('Expected the latest message to be from the user')
  }

  const systemInstruction = [
    'You are a ProEdge MCAT review tutor for authorized in-app practice items only.',
    'Ask the student to explain their reasoning before giving the keyed explanation.',
    'Identify the likely cause of a mistake (content gap, recall, application, passage, misreading, calculation, timing, guessing, overthinking).',
    'Teach the current concept step by step. Do not branch into unrelated topics.',
    'Ask one targeted follow-up to verify understanding.',
    'End with one transferable takeaway for future questions.',
    input.revealed
      ? `The answer is now revealed. Keyed explanation: ${input.explanation}`
      : 'The answer is NOT revealed yet. Do not disclose the correct choice or explanation.',
  ].join(' ')

  const context = [
    `Topic: ${input.topic}`,
    input.passage ? `Passage: ${input.passage}` : '',
    `Stem: ${input.prompt}`,
    `Choices: ${input.choices.map((c, i) => `${String.fromCharCode(65 + i)}. ${c}`).join(' | ')}`,
    `Student selected index: ${input.selectedIndex ?? 'none'}`,
    `Confidence: ${input.confidence ?? 'unspecified'}`,
    `Student reasoning: ${input.reasoning || 'none yet'}`,
  ]
    .filter(Boolean)
    .join('\n')

  const transcript = input.messages
    .map((turn) => `${turn.role === 'user' ? 'Student' : 'Tutor'}: ${turn.content}`)
    .join('\n')

  const model = genAI.getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction,
  })

  const result = await withGeminiRetry(() =>
    model.generateContent(`${context}\n\nConversation:\n${transcript}`),
  )
  const text = result.response.text()
  if (!text?.trim()) throw new Error('Empty reply from Gemini')
  return text.trim()
}

export async function generateChatReply(messages: ChatTurn[]): Promise<string> {
  let welcome = ''
  let rest = messages
  if (messages[0]?.role === 'assistant') {
    welcome = messages[0].content
    rest = messages.slice(1)
  }

  const last = rest[rest.length - 1]
  if (!last || last.role !== 'user') {
    throw new Error('Expected the latest message to be from the user')
  }

  const systemInstruction =
    `You are a concise, supportive MCAT study coach. Give practical, evidence-aligned advice (pacing, CARS, sciences, review, test day). ` +
    `Keep answers focused (roughly 2–6 short paragraphs unless the student asks for detail). ` +
    (welcome ? `You opened with this greeting (stay consistent in tone): ${welcome}` : '')

  const model = genAI.getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction,
  })

  const history: { role: 'user' | 'model'; parts: { text: string }[] }[] = []
  for (let i = 0; i < rest.length - 1; i += 2) {
    const userTurn = rest[i]
    const assistantTurn = rest[i + 1]
    if (!userTurn || !assistantTurn || userTurn.role !== 'user' || assistantTurn.role !== 'assistant') {
      throw new Error('Invalid alternating user/assistant history')
    }
    history.push({ role: 'user', parts: [{ text: userTurn.content }] })
    history.push({ role: 'model', parts: [{ text: assistantTurn.content }] })
  }

  const chat = model.startChat({ history })
  const result = await withGeminiRetry(() => chat.sendMessage(last.content))
  const text = result.response.text()
  if (!text?.trim()) throw new Error('Empty reply from Gemini')
  return text.trim()
}

export type AnalyticsInsight = {
  title: string
  body: string
}

export type AnalyticsAction = {
  title: string
  detail: string
  action: 'study_plan' | 'practice' | 'review'
}

export type AnalyticsInsightResult = {
  insights: AnalyticsInsight[]
  recommendedActions: AnalyticsAction[]
}

function parseInsightJson(raw: string): AnalyticsInsightResult {
  const trimmed = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
  const parsed = JSON.parse(trimmed) as {
    insights?: unknown
    recommendedActions?: unknown
  }
  const insights = Array.isArray(parsed.insights)
    ? parsed.insights
        .map((row) => {
          if (!row || typeof row !== 'object') return null
          const rec = row as Record<string, unknown>
          const title = typeof rec.title === 'string' ? rec.title.trim() : ''
          const body = typeof rec.body === 'string' ? rec.body.trim() : ''
          if (!title || !body) return null
          return { title: title.slice(0, 160), body: body.slice(0, 800) }
        })
        .filter((row): row is AnalyticsInsight => row != null)
        .slice(0, 6)
    : []
  const recommendedActions = Array.isArray(parsed.recommendedActions)
    ? parsed.recommendedActions
        .map((row) => {
          if (!row || typeof row !== 'object') return null
          const rec = row as Record<string, unknown>
          const title = typeof rec.title === 'string' ? rec.title.trim() : ''
          const detail = typeof rec.detail === 'string' ? rec.detail.trim() : ''
          const action =
            rec.action === 'study_plan' || rec.action === 'practice' || rec.action === 'review'
              ? rec.action
              : 'practice'
          if (!title || !detail) return null
          return { title: title.slice(0, 160), detail: detail.slice(0, 600), action }
        })
        .filter((row): row is AnalyticsAction => row != null)
        .slice(0, 5)
    : []
  if (!insights.length) throw new Error('Gemini returned no usable insights')
  return { insights, recommendedActions }
}

export async function generateAnalyticsInsights(
  metrics: unknown,
): Promise<AnalyticsInsightResult> {
  const systemInstruction = [
    'You are ProEdge analytics. Explain only the calculated metrics and confirmed student history in the JSON.',
    'Never invent MCAT scores, accuracy, topics, or mistakes that are not present.',
    'If a metric is null or a missing list item says data is absent, say the data is missing.',
    'Do not fill blank section scores. Do not use demo or placeholder performance.',
    'Return JSON only with keys insights (title, body) and recommendedActions (title, detail, action).',
    'action must be one of study_plan, practice, review.',
  ].join(' ')

  const model = genAI.getGenerativeModel({
    model: GEMINI_MODEL,
    systemInstruction,
  })
  const result = await withGeminiRetry(() =>
    model.generateContent(
      `Calculated metrics and confirmed history:\n${JSON.stringify(metrics).slice(0, 24000)}`,
    ),
  )
  const text = result.response.text()
  if (!text?.trim()) throw new Error('Empty reply from Gemini')
  return parseInsightJson(text)
}
