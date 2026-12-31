import { describe, expect, it } from 'vitest'
import { cleanPdfText, isUsablePdfText } from './pdfTextClean'
import {
  extractScoresFromText,
  isDuplicateReport,
  validateScores,
} from './scorePipeline'
import {
  accuracyPercent,
  averageResponseTimeMs,
  reviewRetentionPercent,
  scoreImprovement,
  studyConsistencyPercent,
  targetGap,
} from './analyticsFormulas'

describe('cleanPdfText', () => {
  it('collapses whitespace and strips control characters', () => {
    expect(cleanPdfText('Total\u0000  Score:\n\n\n515')).toBe('Total Score:\n\n515')
  })

  it('rejects thin text', () => {
    expect(isUsablePdfText('   ')).toBe(false)
    expect(isUsablePdfText('abc')).toBe(false)
    expect(
      isUsablePdfText(
        'AAMC MCAT Score Report Total Score 515 Chemical and Physical Foundations of Biological Systems 128 Critical Analysis 129',
      ),
    ).toBe(true)
  })
})

describe('extractScoresFromText', () => {
  it('reads labeled total and section scores', () => {
    const text = `
      MCAT Score Report
      Test Date: 2026-03-12
      Total Score: 515
      Chemical and Physical Foundations of Biological Systems 128
      Critical Analysis and Reasoning Skills 129
      Biological and Biochemical Foundations of Living Systems 130
      Psychological, Social, and Biological Foundations of Behavior 128
      Percentile: 90
    `
    const scores = extractScoresFromText(text)
    expect(scores.totalScore).toBe(515)
    expect(scores.chemPhysScore).toBe(128)
    expect(scores.carsScore).toBe(129)
    expect(scores.bioBiochemScore).toBe(130)
    expect(scores.psychSocScore).toBe(128)
    expect(scores.percentile).toBe(90)
    expect(scores.testDate).toBe('2026-03-12')
  })

  it('leaves missing scores null', () => {
    const scores = extractScoresFromText('Practice exam notes with no scaled scores.')
    expect(scores.totalScore).toBeNull()
    expect(scores.carsScore).toBeNull()
  })

  const missingCases: Array<{
    name: string
    missingLine: string
    field: 'chemPhysScore' | 'carsScore' | 'bioBiochemScore' | 'psychSocScore'
  }> = [
    {
      name: 'Chem/Phys',
      missingLine:
        'Chemical and Physical Foundations of Biological Systems Missing',
      field: 'chemPhysScore',
    },
    {
      name: 'CARS',
      missingLine: 'Critical Analysis and Reasoning Skills Missing',
      field: 'carsScore',
    },
    {
      name: 'Bio/Biochem',
      missingLine:
        'Biological and Biochemical Foundations of Living Systems Missing',
      field: 'bioBiochemScore',
    },
    {
      name: 'Psych/Soc',
      missingLine:
        'Psychological, Social, and Biological Foundations of Behavior Missing',
      field: 'psychSocScore',
    },
  ]

  it.each(missingCases)(
    'does not reuse the next section score when $name is Missing',
    ({ missingLine, field }) => {
      const lines = [
        'MCAT practice score report',
        'Test Date: 2026-12-06',
        'Total Score: 515',
        field === 'chemPhysScore'
          ? missingLine
          : 'Chemical and Physical Foundations of Biological Systems 128',
        field === 'carsScore'
          ? missingLine
          : 'Critical Analysis and Reasoning Skills 129',
        field === 'bioBiochemScore'
          ? missingLine
          : 'Biological and Biochemical Foundations of Living Systems 130',
        field === 'psychSocScore'
          ? missingLine
          : 'Psychological, Social, and Biological Foundations of Behavior 128',
      ]
      const scores = extractScoresFromText(lines.join('\n'))
      expect(scores.totalScore).toBe(515)
      expect(scores[field]).toBeNull()
      if (field !== 'chemPhysScore') expect(scores.chemPhysScore).toBe(128)
      if (field !== 'carsScore') expect(scores.carsScore).toBe(129)
      if (field !== 'bioBiochemScore') expect(scores.bioBiochemScore).toBe(130)
      if (field !== 'psychSocScore') expect(scores.psychSocScore).toBe(128)
    },
  )

  it('treats N/A, blank, and unavailable section values as null', () => {
    const na = extractScoresFromText(`
      Total Score: 515
      Chemical and Physical Foundations of Biological Systems 128
      Critical Analysis and Reasoning Skills N/A
      Biological and Biochemical Foundations of Living Systems 130
      Psychological, Social, and Biological Foundations of Behavior 128
    `)
    expect(na.carsScore).toBeNull()
    expect(na.bioBiochemScore).toBe(130)

    const unavailable = extractScoresFromText(`
      Total Score: 515
      Chemical and Physical Foundations of Biological Systems 128
      Critical Analysis and Reasoning Skills unavailable
      Biological and Biochemical Foundations of Living Systems 130
      Psychological, Social, and Biological Foundations of Behavior 128
    `)
    expect(unavailable.carsScore).toBeNull()

    const blank = extractScoresFromText(`
      Total Score: 515
      Chemical and Physical Foundations of Biological Systems 128
      Critical Analysis and Reasoning Skills
      Biological and Biochemical Foundations of Living Systems 130
      Psychological, Social, and Biological Foundations of Behavior 128
    `)
    expect(blank.carsScore).toBeNull()
    expect(blank.bioBiochemScore).toBe(130)
  })

  it('extracts 06-missing.pdf values without filling CARS from Biology', () => {
    const scores = extractScoresFromText(`
      PROEDGE / SYNTHETIC TEST DOCUMENT
      MCAT practice score report
      Test Date: 2026-12-06
      Total Score: 515
      Chemical and Physical Foundations of Biological Systems 128
      Critical Analysis and Reasoning Skills Missing
      Biological and Biochemical Foundations of Living Systems 130
      Psychological, Social, and Biological Foundations of Behavior 128
      For software testing only. No real student data.
    `)
    expect(scores).toMatchObject({
      totalScore: 515,
      chemPhysScore: 128,
      carsScore: null,
      bioBiochemScore: 130,
      psychSocScore: 128,
      testDate: '2026-12-06',
    })
  })
})

describe('validateScores', () => {
  it('rejects totals and sections outside MCAT ranges', () => {
    const result = validateScores({ totalScore: 400, carsScore: 140 })
    expect(result.errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(['total_range', 'section_range']),
    )
  })

  it('requires four sections to sum to the total', () => {
    const result = validateScores({
      totalScore: 515,
      chemPhysScore: 128,
      carsScore: 128,
      bioBiochemScore: 128,
      psychSocScore: 128,
    })
    expect(result.errors.some((e) => e.code === 'section_sum')).toBe(true)
  })

  it('accepts a valid full-length set', () => {
    const result = validateScores({
      totalScore: 515,
      chemPhysScore: 128,
      carsScore: 129,
      bioBiochemScore: 130,
      psychSocScore: 128,
    })
    expect(result.errors).toEqual([])
  })

  it('does not invent missing values', () => {
    const result = validateScores({ totalScore: 510 })
    expect(result.scores.carsScore).toBeNull()
    expect(result.warnings.some((w) => w.code === 'no_scores')).toBe(false)
  })

  it('does not check section sum unless all four scores exist', () => {
    const result = validateScores({
      totalScore: 515,
      chemPhysScore: 128,
      carsScore: null,
      bioBiochemScore: 130,
      psychSocScore: 128,
    })
    expect(result.errors.some((e) => e.code === 'section_sum')).toBe(false)
    expect(result.scores.carsScore).toBeNull()
  })

  it('returns field-specific messages without duplicates', () => {
    const result = validateScores({
      totalScore: 400,
      carsScore: 140,
      chemPhysScore: 100,
    })
    const messages = result.errors.map((e) => e.message)
    expect(messages).toEqual([
      'Total score must be between 472 and 528.',
      'Chem/Phys must be between 118 and 132.',
      'CARS must be between 118 and 132.',
    ])
    expect(new Set(messages).size).toBe(messages.length)
    expect(result.errors.find((e) => e.field === 'carsScore')?.message).toBe(
      'CARS must be between 118 and 132.',
    )
  })
})

describe('isDuplicateReport', () => {
  it('detects the same user, date, total, and filename', () => {
    const incoming = {
      userId: 'local:a@test.com',
      testDate: '2026-03-12',
      totalScore: 515,
      sourceFileName: 'report.pdf',
      fileHash: 'abc',
    }
    expect(
      isDuplicateReport(incoming, [
        {
          userId: 'local:a@test.com',
          testDate: '2026-03-12',
          totalScore: 515,
          sourceFileName: 'report.pdf',
          fileHash: 'zzz',
        },
      ]),
    ).toBe(true)
  })

  it('does not treat another user as a duplicate', () => {
    expect(
      isDuplicateReport(
        {
          userId: 'local:a@test.com',
          testDate: '2026-03-12',
          totalScore: 515,
          sourceFileName: 'report.pdf',
          fileHash: 'abc',
        },
        [
          {
            userId: 'local:b@test.com',
            testDate: '2026-03-12',
            totalScore: 515,
            sourceFileName: 'report.pdf',
            fileHash: 'abc',
          },
        ],
      ),
    ).toBe(false)
  })
})

describe('analytics formulas', () => {
  it('computes accuracy, gap, consistency, retention, and timing', () => {
    expect(accuracyPercent(8, 10)).toBe(80)
    expect(accuracyPercent(0, 0)).toBeNull()
    expect(scoreImprovement(502, 515)).toBe(13)
    expect(scoreImprovement(502, null)).toBeNull()
    expect(targetGap(510, 515)).toBe(5)
    expect(studyConsistencyPercent(3, 4)).toBe(75)
    expect(reviewRetentionPercent(2, 4)).toBe(50)
    expect(averageResponseTimeMs([1000, 3000])).toBe(2000)
  })
})
