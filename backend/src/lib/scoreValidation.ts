export type ExtractedScores = {
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  percentile: number | null
  testDate: string | null
}

export type ScoreField = keyof ExtractedScores | 'form'

export type ScoreWarning = {
  code: string
  message: string
  field?: ScoreField
}

export type ScoreValidation = {
  scores: ExtractedScores
  warnings: ScoreWarning[]
  errors: ScoreWarning[]
}

const TOTAL_MIN = 472
const TOTAL_MAX = 528
const SECTION_MIN = 118
const SECTION_MAX = 132

function inRange(n: number | null, min: number, max: number): boolean {
  return n != null && Number.isInteger(n) && n >= min && n <= max
}

export function asNullableInt(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(n) ? n : null
}

export function normalizeScoreDraft(input: Partial<ExtractedScores> | Record<string, unknown>): ExtractedScores {
  const rec = input as Record<string, unknown>
  const testDate = rec.testDate
  return {
    totalScore: asNullableInt(rec.totalScore),
    carsScore: asNullableInt(rec.carsScore),
    bioBiochemScore: asNullableInt(rec.bioBiochemScore),
    chemPhysScore: asNullableInt(rec.chemPhysScore),
    psychSocScore: asNullableInt(rec.psychSocScore),
    percentile: asNullableInt(rec.percentile),
    testDate:
      typeof testDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(testDate)
        ? testDate
        : null,
  }
}

function uniqueWarnings(items: ScoreWarning[]): ScoreWarning[] {
  const seen = new Set<string>()
  const out: ScoreWarning[] = []
  for (const item of items) {
    const key = `${item.field ?? 'form'}|${item.code}|${item.message}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

export function validateScores(input: Partial<ExtractedScores> | Record<string, unknown>): ScoreValidation {
  const scores = normalizeScoreDraft(input)
  const warnings: ScoreWarning[] = []
  const errors: ScoreWarning[] = []

  if (scores.totalScore != null && !inRange(scores.totalScore, TOTAL_MIN, TOTAL_MAX)) {
    errors.push({
      code: 'total_range',
      field: 'totalScore',
      message: 'Total score must be between 472 and 528.',
    })
  }

  const sections: Array<[keyof ExtractedScores, string, number | null]> = [
    ['chemPhysScore', 'Chem/Phys', scores.chemPhysScore],
    ['carsScore', 'CARS', scores.carsScore],
    ['bioBiochemScore', 'Bio/Biochem', scores.bioBiochemScore],
    ['psychSocScore', 'Psych/Soc', scores.psychSocScore],
  ]
  for (const [field, label, value] of sections) {
    if (value != null && !inRange(value, SECTION_MIN, SECTION_MAX)) {
      errors.push({
        code: 'section_range',
        field,
        message: `${label} must be between 118 and 132.`,
      })
    }
  }

  if (scores.percentile != null && (scores.percentile < 0 || scores.percentile > 100)) {
    errors.push({
      code: 'percentile_range',
      field: 'percentile',
      message: 'Percentile must be between 0 and 100.',
    })
  }

  const allSections = sections.every(([, , value]) => value != null)
  if (allSections && scores.totalScore != null) {
    const sum =
      (scores.chemPhysScore ?? 0) +
      (scores.carsScore ?? 0) +
      (scores.bioBiochemScore ?? 0) +
      (scores.psychSocScore ?? 0)
    if (sum !== scores.totalScore) {
      errors.push({
        code: 'section_sum',
        field: 'form',
        message: `Section scores add to ${sum}, which does not match total ${scores.totalScore}.`,
      })
    }
  } else if (allSections && scores.totalScore == null) {
    warnings.push({
      code: 'missing_total',
      field: 'totalScore',
      message: 'All four section scores are present, but the total is missing. Confirm the total before saving.',
    })
  }

  if (
    scores.totalScore == null &&
    scores.carsScore == null &&
    scores.bioBiochemScore == null &&
    scores.chemPhysScore == null &&
    scores.psychSocScore == null
  ) {
    warnings.push({
      code: 'no_scores',
      field: 'form',
      message: 'No MCAT scores were detected. Enter any values you can confirm from the report, or leave them blank.',
    })
  }

  return {
    scores,
    warnings: uniqueWarnings(warnings),
    errors: uniqueWarnings(errors),
  }
}

export function cleanPdfText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ ]+\n/g, '\n')
    .trim()
}

function firstInt(text: string, patterns: RegExp[]): number | null {
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (!match?.[1]) continue
    const n = Number.parseInt(match[1], 10)
    if (Number.isFinite(n)) return n
  }
  return null
}

type SectionScoreKey =
  | 'chemPhysScore'
  | 'carsScore'
  | 'bioBiochemScore'
  | 'psychSocScore'

const SECTION_HEADINGS: Array<{ key: SectionScoreKey; re: RegExp }> = [
  {
    key: 'chemPhysScore',
    re: /chemical and physical(?: foundations(?: of biological systems)?)?|chem(?:istry)?\s*(?:\/|&|and)\s*phys(?:ics)?/gi,
  },
  {
    key: 'carsScore',
    re: /critical analysis and reasoning(?: skills)?|\bcars\b/gi,
  },
  {
    key: 'bioBiochemScore',
    re: /biological and biochemical(?: foundations(?: of living systems)?)?|bio(?:logy)?\s*(?:\/|&|and)\s*biochem(?:istry)?/gi,
  },
  {
    key: 'psychSocScore',
    re: /psychological,?\s+social(?:,?\s+and biological foundations(?: of behavior)?)?|psych(?:ology)?\s*(?:\/|&|and)\s*soc(?:iology)?/gi,
  },
]

const MISSING_VALUE =
  /\b(?:missing|n\/a|unavailable|not available|not reported|none)\b|(?:^|[\s:])(?:--|—|–)(?:$|[\s,;])/i

function findSectionHits(text: string): Array<{
  key: SectionScoreKey
  start: number
  end: number
}> {
  const hits: Array<{ key: SectionScoreKey; start: number; end: number }> = []
  for (const heading of SECTION_HEADINGS) {
    const re = new RegExp(heading.re.source, heading.re.flags)
    let match: RegExpExecArray | null
    while ((match = re.exec(text))) {
      hits.push({
        key: heading.key,
        start: match.index,
        end: match.index + match[0].length,
      })
      if (match[0].length === 0) re.lastIndex += 1
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end)
  const kept: typeof hits = []
  for (const hit of hits) {
    const prev = kept[kept.length - 1]
    if (prev && hit.start < prev.end) continue
    kept.push(hit)
  }
  return kept
}

function sectionWindow(
  text: string,
  hits: Array<{ key: SectionScoreKey; start: number; end: number }>,
  key: SectionScoreKey,
): string | null {
  const index = hits.findIndex((hit) => hit.key === key)
  if (index < 0) return null
  const hit = hits[index]
  const next = hits[index + 1]
  return text.slice(hit.end, next ? next.start : text.length)
}

function scoreFromSectionWindow(window: string | null): number | null {
  if (window == null) return null
  const trimmed = window.trim()
  if (!trimmed) return null
  const missing = trimmed.search(MISSING_VALUE)
  const found = trimmed.match(/\b(11[89]|12[0-9]|13[0-2])\b/)
  if (missing >= 0 && (!found || missing < (found.index ?? 0))) return null
  if (!found) return null
  const n = Number.parseInt(found[1], 10)
  return n >= SECTION_MIN && n <= SECTION_MAX ? n : null
}

function labeledSectionScore(text: string, patterns: RegExp[]): number | null {
  return firstInt(text, patterns)
}

function extractDate(text: string): string | null {
  const patterns = [
    /test date[:\s]*([A-Za-z]+ \d{1,2},?\s*\d{4})/i,
    /date[:\s]*(\d{1,2}\/\d{1,2}\/\d{4})/,
    /(\d{4}-\d{2}-\d{2})/,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (!match?.[1]) continue
    const parsed = new Date(match[1])
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10)
    }
  }
  return null
}

export function extractScoresFromText(raw: string): ExtractedScores {
  const text = cleanPdfText(raw).replace(/\s+/g, ' ')
  const totalLabeled = firstInt(text, [
    /total score[:\s#]*(\d{3})\b/i,
    /mcat total[:\s#]*(\d{3})\b/i,
    /composite score[:\s#]*(\d{3})\b/i,
    /overall score[:\s#]*(\d{3})\b/i,
    /scaled score[:\s#]*(\d{3})\s*\/\s*528/i,
  ])
  const totalScore =
    totalLabeled != null && totalLabeled >= TOTAL_MIN && totalLabeled <= TOTAL_MAX
      ? totalLabeled
      : null

  const clampSection = (n: number | null) =>
    n != null && n >= SECTION_MIN && n <= SECTION_MAX ? n : null

  const hits = findSectionHits(text)
  const carsScore =
    scoreFromSectionWindow(sectionWindow(text, hits, 'carsScore')) ??
    (hits.some((hit) => hit.key === 'carsScore')
      ? null
      : labeledSectionScore(text, [/\bcars\b[:\s#]+(\d{3})\b/i]))
  const bioBiochemScore =
    scoreFromSectionWindow(sectionWindow(text, hits, 'bioBiochemScore')) ??
    (hits.some((hit) => hit.key === 'bioBiochemScore')
      ? null
      : labeledSectionScore(text, [
          /bio(?:logical)?[\/\s&,]+biochem(?:ical)?[:\s#]+(\d{3})\b/i,
          /bio\/biochem[:\s#]+(\d{3})\b/i,
        ]))
  const chemPhysScore =
    scoreFromSectionWindow(sectionWindow(text, hits, 'chemPhysScore')) ??
    (hits.some((hit) => hit.key === 'chemPhysScore')
      ? null
      : labeledSectionScore(text, [
          /chem(?:ical)?[\/\s&,]+phys(?:ical)?[:\s#]+(\d{3})\b/i,
          /chem\/phys[:\s#]+(\d{3})\b/i,
        ]))
  const psychSocScore =
    scoreFromSectionWindow(sectionWindow(text, hits, 'psychSocScore')) ??
    (hits.some((hit) => hit.key === 'psychSocScore')
      ? null
      : labeledSectionScore(text, [
          /psych(?:ological)?[\/\s&,]+soc(?:ial)?[:\s#]+(\d{3})\b/i,
          /psych\/soc[:\s#]+(\d{3})\b/i,
        ]))

  const percentileRaw = firstInt(text, [
    /percentile[:\s]*(\d{1,3})\b/i,
    /(\d{1,3})(?:st|nd|rd|th)?\s*percentile/i,
  ])

  return {
    totalScore,
    carsScore: clampSection(carsScore),
    bioBiochemScore: clampSection(bioBiochemScore),
    chemPhysScore: clampSection(chemPhysScore),
    psychSocScore: clampSection(psychSocScore),
    percentile:
      percentileRaw != null && percentileRaw >= 0 && percentileRaw <= 100
        ? percentileRaw
        : null,
    testDate: extractDate(raw),
  }
}

export type DuplicateRow = {
  userId: string
  testDate: string | null
  totalScore: number | null
  sourceFileName: string | null
  fileHash: string | null
}

export function isDuplicateReport(incoming: DuplicateRow, existing: DuplicateRow[]): boolean {
  const incomingName = (incoming.sourceFileName ?? '').trim().toLowerCase()
  const incomingHash = (incoming.fileHash ?? '').trim().toLowerCase()
  return existing.some((row) => {
    if (row.userId !== incoming.userId) return false
    const sameHash =
      Boolean(incomingHash) &&
      incomingHash === (row.fileHash ?? '').trim().toLowerCase()
    const sameFileDateTotal =
      incomingName !== '' &&
      incomingName === (row.sourceFileName ?? '').trim().toLowerCase() &&
      incoming.testDate === row.testDate &&
      incoming.totalScore === row.totalScore
    const sameDateTotal =
      incoming.testDate != null &&
      incoming.totalScore != null &&
      incoming.testDate === row.testDate &&
      incoming.totalScore === row.totalScore
    return sameHash || sameFileDateTotal || sameDateTotal
  })
}

export function scoresAreValidForImport(scores: {
  totalScore: number | null
  carsScore: number | null
  bioBiochemScore: number | null
  chemPhysScore: number | null
  psychSocScore: number | null
  percentile?: number | null
}): boolean {
  return validateScores(scores).errors.length === 0
}
