export type OnboardingProfileInput = {
  name?: unknown
  studyStatus?: unknown
  hoursPerDay?: unknown
  studyLoad?: unknown
  targetScore?: unknown
  baselineScore?: unknown
  baselineUnknown?: unknown
  examDate?: unknown
  studyDays?: unknown
  resources?: unknown
  resourcesUndecided?: unknown
  resourceOtherDetail?: unknown
  ankiDecks?: unknown
  ankiStatus?: unknown
  weakSections?: unknown
  weakSectionsUnknown?: unknown
  preferredStudyStartMin?: unknown
  preferredStudyEndMin?: unknown
}

export type ValidationIssue = {
  field: string
  message: string
}

const STUDY_STATUSES = new Set([
  'full_time_student',
  'part_time_student',
  'gap_year',
  'working_full_time',
  'full-time-student',
  'part-time-student',
  'working-full-time',
])

const ANKI_STATUSES = new Set(['selected', 'none', 'undecided'])

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => String(item).trim()).filter(Boolean)
    : []
}

function asNumberArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    : []
}

function localTodayIso(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function validateCompletedOnboarding(
  input: OnboardingProfileInput,
  now = new Date(),
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const name = asString(input.name)
  if (!name) issues.push({ field: 'name', message: 'Enter a preferred name.' })

  const studyStatus = asString(input.studyStatus)
  if (!STUDY_STATUSES.has(studyStatus)) {
    issues.push({ field: 'studyStatus', message: 'Choose your current student status.' })
  }

  const hours = asNumber(input.hoursPerDay)
  if (hours == null || hours < 1 || hours > 12) {
    issues.push({ field: 'hoursPerDay', message: 'Choose between 1 and 12 study hours per day.' })
  }

  const target = asNumber(input.targetScore)
  if (target == null || target < 472 || target > 528) {
    issues.push({ field: 'targetScore', message: 'Target score must be between 472 and 528.' })
  }

  const baselineUnknown = input.baselineUnknown === true
  const baseline = asNumber(input.baselineScore)
  if (!baselineUnknown) {
    if (baseline == null || baseline < 472 || baseline > 528) {
      issues.push({
        field: 'baselineScore',
        message: 'Enter a baseline score from 472 to 528, or mark it unknown.',
      })
    }
  }

  const examDate = asString(input.examDate)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    issues.push({ field: 'examDate', message: 'Choose an exam date.' })
  } else if (examDate < localTodayIso(now)) {
    issues.push({ field: 'examDate', message: 'Exam date cannot be in the past.' })
  }

  const studyDays = asNumberArray(input.studyDays)
  if (studyDays.length === 0) {
    issues.push({ field: 'studyDays', message: 'Select at least one study day.' })
  }

  const startMin = asNumber(input.preferredStudyStartMin)
  const endMin = asNumber(input.preferredStudyEndMin)
  const start = startMin ?? 8 * 60
  const end = endMin ?? 22 * 60
  if (start < 0 || start > 23 * 60 + 59 || end < 0 || end > 24 * 60) {
    issues.push({
      field: 'preferredStudyHours',
      message: 'Preferred study times must fall between 12:00am and 11:59pm.',
    })
  } else if (end <= start) {
    issues.push({
      field: 'preferredStudyHours',
      message: 'Preferred study end time must be after the start time.',
    })
  } else if (hours != null && (end - start) / 60 + 1e-6 < hours) {
    issues.push({
      field: 'preferredStudyHours',
      message: 'Preferred study window must be at least as long as your daily study hours.',
    })
  }

  const resourcesUndecided = input.resourcesUndecided === true
  const resources = asStringArray(input.resources)
  const otherDetail = asString(input.resourceOtherDetail)
  if (!resourcesUndecided && resources.length === 0) {
    issues.push({
      field: 'resources',
      message: 'Select a study resource, or choose “I haven’t chosen my study resources yet”.',
    })
  }
  if (resources.includes('Other') && !otherDetail) {
    issues.push({ field: 'resourceOtherDetail', message: 'Name the other study resource.' })
  }

  const ankiStatus = asString(input.ankiStatus) || (asStringArray(input.ankiDecks).length > 0 ? 'selected' : '')
  if (ankiStatus && !ANKI_STATUSES.has(ankiStatus)) {
    issues.push({ field: 'ankiStatus', message: 'Choose a valid Anki option.' })
  }
  if (ankiStatus === 'selected' && asStringArray(input.ankiDecks).length === 0) {
    issues.push({ field: 'ankiDecks', message: 'Select at least one Anki deck, or mark Anki as unused.' })
  }

  return issues
}

export function isLegacyCompletedProfile(row: {
  name?: unknown
  studyStatus?: unknown
  examDate?: unknown
  resources?: unknown
  ankiDecks?: unknown
  weakSections?: unknown
}): boolean {
  return Boolean(
    asString(row.name) &&
      asString(row.studyStatus) &&
      asString(row.examDate) &&
      asStringArray(row.resources).length > 0 &&
      asStringArray(row.ankiDecks).length > 0 &&
      asStringArray(row.weakSections).length > 0,
  )
}
