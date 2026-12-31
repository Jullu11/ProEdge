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
