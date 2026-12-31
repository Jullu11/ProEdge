import { execute } from './db'

export async function ensureAnalyticsSchema(): Promise<void> {
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS journal_entries JSONB NOT NULL DEFAULT '[]'::jsonb`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS study_day_todos JSONB NOT NULL DEFAULT '[]'::jsonb`)

  await execute(`
    CREATE TABLE IF NOT EXISTS analytics_reports (
      report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id VARCHAR(255) NOT NULL,
      source_file_name VARCHAR(255),
      file_hash TEXT,
      extraction_method VARCHAR(20) NOT NULL DEFAULT 'pdfjs',
      raw_excerpt TEXT,
      cleaned_text TEXT,
      total_score NUMERIC(3),
      cars_score NUMERIC(3),
      bio_biochem_score NUMERIC(3),
      chem_phys_score NUMERIC(3),
      psych_soc_score NUMERIC(3),
      percentile NUMERIC(5,2),
      test_date DATE,
      confirmation_status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
      warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      confirmed_at TIMESTAMPTZ
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS analytics_reports_user_idx
      ON analytics_reports (user_id, confirmed_at DESC NULLS LAST, created_at DESC)
  `)

  await execute(`ALTER TABLE diagnostic_scores ADD COLUMN IF NOT EXISTS report_id UUID`)
  await execute(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'diagnostic_scores_report_id_fkey'
      ) THEN
        ALTER TABLE diagnostic_scores
          ADD CONSTRAINT diagnostic_scores_report_id_fkey
          FOREIGN KEY (report_id) REFERENCES analytics_reports(report_id) ON DELETE CASCADE;
      END IF;
    END $$;
  `)
  await execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS diagnostic_scores_report_id_uidx
      ON diagnostic_scores (report_id)
      WHERE report_id IS NOT NULL
  `)
  await execute(`
    WITH report_groups AS (
      SELECT user_id, test_date, total_score,
             COUNT(*) AS report_count,
             MIN(report_id::text)::uuid AS report_id
      FROM analytics_reports
      WHERE confirmation_status = 'confirmed'
      GROUP BY user_id, test_date, total_score
    ),
    score_groups AS (
      SELECT user_id, test_date, total_score,
             COUNT(*) AS score_count,
             MIN(score_id::text)::uuid AS score_id
      FROM diagnostic_scores
      WHERE source = 'analytics_pdf'
      GROUP BY user_id, test_date, total_score
    )
    UPDATE diagnostic_scores AS d
    SET report_id = r.report_id
    FROM report_groups r
    JOIN score_groups s
      ON s.user_id = r.user_id
     AND s.test_date IS NOT DISTINCT FROM r.test_date
     AND s.total_score IS NOT DISTINCT FROM r.total_score
    WHERE d.score_id = s.score_id
      AND r.report_count = 1
      AND s.score_count = 1
      AND d.report_id IS NULL
  `)

  await execute(`
    CREATE TABLE IF NOT EXISTS topic_performance (
      user_id VARCHAR(255) NOT NULL,
      topic VARCHAR(200) NOT NULL,
      section_key VARCHAR(40),
      attempts INTEGER NOT NULL DEFAULT 0,
      correct INTEGER NOT NULL DEFAULT 0,
      last_practiced TIMESTAMPTZ,
      PRIMARY KEY (user_id, topic)
    )
  `)

  await execute(`
    CREATE TABLE IF NOT EXISTS ai_recommendations (
      rec_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id VARCHAR(255) NOT NULL,
      metrics_hash TEXT NOT NULL,
      insights JSONB NOT NULL DEFAULT '[]'::jsonb,
      actions JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS ai_recommendations_user_idx
      ON ai_recommendations (user_id, created_at DESC)
  `)
}
