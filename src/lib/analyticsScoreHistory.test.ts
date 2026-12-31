import { describe, expect, it } from 'vitest'
import {
  examDisplayName,
  filterScoreTrend,
  isOfficialExamScore,
  shouldLinkHistoricalPair,
  targetStatus,
  type ScoreTrendPoint,
} from './analyticsScoreHistory'

const uploaded: ScoreTrendPoint = {
  testDate: '2026-12-15',
  totalScore: 512,
  carsScore: 126,
  bioBiochemScore: 129,
  chemPhysScore: 127,
  psychSocScore: 130,
  source: 'analytics_pdf',
  reportId: 'report-a',
  sourceFileName: 'qa-scan-report-a.pdf',
}

const manual: ScoreTrendPoint = {
  testDate: '2026-10-01',
  totalScore: 505,
  carsScore: null,
  bioBiochemScore: null,
  chemPhysScore: null,
  psychSocScore: null,
  source: 'manual',
  scoreId: 'score-manual',
}

const diagnostic: ScoreTrendPoint = {
  testDate: '2026-11-02',
  totalScore: 500,
  carsScore: 125,
  bioBiochemScore: 126,
  chemPhysScore: 124,
  psychSocScore: 125,
  source: 'pdf_import',
  scoreId: 'score-pdf',
}

const mini: ScoreTrendPoint = {
  testDate: '2026-09-01',
  totalScore: 498,
  carsScore: 124,
  bioBiochemScore: 125,
  chemPhysScore: 124,
  psychSocScore: 125,
  source: 'mini_diagnostic',
  scoreId: 'score-mini',
}

describe('official score history', () => {
  it('keeps uploaded, manual, and diagnostic PDF scores on the 472-528 scale', () => {
    expect(isOfficialExamScore(512, 'analytics_pdf')).toBe(true)
    expect(isOfficialExamScore(505, 'manual')).toBe(true)
    expect(isOfficialExamScore(500, 'pdf_import')).toBe(true)
  })

  it('excludes mini-diagnostic scores and totals outside the official scale', () => {
    expect(isOfficialExamScore(498, 'mini_diagnostic')).toBe(false)
    expect(isOfficialExamScore(498, 'diagnostic_test')).toBe(false)
    expect(isOfficialExamScore(460, 'manual')).toBe(false)
  })

  it('filters by source and date without mixing incompatible scores', () => {
    const points = [uploaded, manual, diagnostic, mini]
    expect(filterScoreTrend(points, 'all').map((point) => point.source)).toEqual([
      'analytics_pdf',
      'manual',
      'pdf_import',
    ])
    expect(filterScoreTrend(points, 'manual')).toEqual([manual])
    expect(filterScoreTrend(points, 'pdf_import')).toEqual([diagnostic])
    expect(filterScoreTrend(points, 'analytics_pdf', '2026-12-01', '2026-12-31')).toEqual([
      uploaded,
    ])
  })

  it('labels exam names from the stored source', () => {
    expect(examDisplayName(uploaded)).toBe('qa-scan-report-a.pdf')
    expect(examDisplayName(manual)).toBe('Manual score')
    expect(examDisplayName(diagnostic)).toBe('Diagnostic PDF')
  })
})

describe('target status', () => {
  it('shows target achieved when the score equals the target', () => {
    expect(targetStatus(515, 515)).toEqual({
      label: 'Target achieved',
      value: 0,
      hint: 'On target',
    })
  })

  it('shows above target when the score exceeds the target', () => {
    expect(targetStatus(518, 515)).toEqual({
      label: 'Above target',
      value: 3,
      hint: 'Points above target',
    })
  })

  it('keeps remaining gap when the score is below the target', () => {
    expect(targetStatus(512, 515)).toEqual({
      label: 'Remaining gap',
      value: 3,
      hint: 'Points to target',
    })
  })
})

describe('historical report linking', () => {
  it('links only unambiguous one-to-one date and total matches', () => {
    expect(shouldLinkHistoricalPair(1, 1)).toBe(true)
    expect(shouldLinkHistoricalPair(2, 1)).toBe(false)
    expect(shouldLinkHistoricalPair(1, 2)).toBe(false)
    expect(shouldLinkHistoricalPair(2, 2)).toBe(false)
  })
})
