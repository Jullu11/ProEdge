-- ProEdge Lakebase Postgres schema
-- Run via: npm run init-db

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  user_id    VARCHAR(255) PRIMARY KEY,
  email      VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  profile_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        VARCHAR(255) NOT NULL UNIQUE,
  name           VARCHAR(255),
  study_status   VARCHAR(50),
  hours_per_day  NUMERIC(4,1),
  study_load     VARCHAR(50),
  target_score   NUMERIC(3),
  baseline_score NUMERIC(3),
  exam_date      DATE,
  resources      JSONB NOT NULL DEFAULT '[]'::jsonb,
  anki_decks     JSONB NOT NULL DEFAULT '[]'::jsonb,
  weak_sections  JSONB NOT NULL DEFAULT '[]'::jsonb,
  study_days     JSONB NOT NULL DEFAULT '[]'::jsonb,
  journal_entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  study_day_todos JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS study_plans (
  plan_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      VARCHAR(255) NOT NULL,
  plan_data    JSONB NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS study_plans_user_active_idx
  ON study_plans (user_id, is_active, generated_at DESC);

CREATE TABLE IF NOT EXISTS diagnostic_scores (
  score_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            VARCHAR(255) NOT NULL,
  total_score        NUMERIC(3),
  cars_score         NUMERIC(3),
  bio_biochem_score  NUMERIC(3),
  chem_phys_score    NUMERIC(3),
  psych_soc_score    NUMERIC(3),
  percentile         NUMERIC(5,2),
  test_date          DATE,
  source             VARCHAR(20) NOT NULL DEFAULT 'manual',
  raw_pdf_text       TEXT,
  report_id          UUID,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS diagnostic_scores_user_date_idx
  ON diagnostic_scores (user_id, test_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS progress_logs (
  log_id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              VARCHAR(255) NOT NULL,
  log_date             DATE NOT NULL DEFAULT CURRENT_DATE,
  hours_studied        NUMERIC(4,1),
  topics_covered       JSONB NOT NULL DEFAULT '[]'::jsonb,
  anki_cards_reviewed  INTEGER NOT NULL DEFAULT 0,
  notes                TEXT,
  mood                 VARCHAR(10),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS progress_logs_user_date_idx
  ON progress_logs (user_id, log_date DESC);

-- Smart Review: original attempts stay immutable; review work is stored separately.
CREATE TABLE IF NOT EXISTS practice_attempts (
  attempt_id      VARCHAR(80) PRIMARY KEY,
  user_id         VARCHAR(255) NOT NULL,
  source          VARCHAR(40) NOT NULL,
  completed_at    TIMESTAMPTZ NOT NULL,
  overall_correct INTEGER NOT NULL,
  overall_total   INTEGER NOT NULL,
  payload         JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS practice_attempts_user_idx
  ON practice_attempts (user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS practice_attempt_items (
  item_id            VARCHAR(80) PRIMARY KEY,
  attempt_id         VARCHAR(80) NOT NULL,
  user_id            VARCHAR(255) NOT NULL,
  source_question_id VARCHAR(80) NOT NULL,
  payload            JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS practice_attempt_items_user_idx
  ON practice_attempt_items (user_id, source_question_id);

CREATE TABLE IF NOT EXISTS review_sessions (
  session_id   VARCHAR(80) PRIMARY KEY,
  user_id      VARCHAR(255) NOT NULL,
  mode         VARCHAR(20) NOT NULL,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  payload      JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS review_item_attempts (
  review_item_id VARCHAR(80) PRIMARY KEY,
  session_id     VARCHAR(80) NOT NULL,
  user_id        VARCHAR(255) NOT NULL,
  payload        JSONB NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS error_log_entries (
  entry_id   VARCHAR(80) PRIMARY KEY,
  user_id    VARCHAR(255) NOT NULL,
  category   VARCHAR(40) NOT NULL,
  payload    JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS srs_cards (
  user_id            VARCHAR(255) NOT NULL,
  source_question_id VARCHAR(80) NOT NULL,
  payload            JSONB NOT NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, source_question_id)
);

-- Local demo accounts and session tokens. Email alone is not enough to call the API.
CREATE TABLE IF NOT EXISTS local_accounts (
  email          VARCHAR(255) PRIMARY KEY,
  name           VARCHAR(255) NOT NULL,
  password_hash  TEXT,
  password_salt  TEXT,
  provider       VARCHAR(20) NOT NULL DEFAULT 'password',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS local_sessions (
  token_hash  TEXT PRIMARY KEY,
  email       VARCHAR(255) NOT NULL REFERENCES local_accounts(email) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS local_sessions_email_idx
  ON local_sessions (email, expires_at DESC);

-- Google Calendar OAuth tokens for schedule-aware study planning.
CREATE TABLE IF NOT EXISTS google_calendar_connections (
  user_id        VARCHAR(255) PRIMARY KEY,
  email          VARCHAR(255),
  access_token   TEXT NOT NULL,
  refresh_token  TEXT,
  expiry_ms      BIGINT NOT NULL,
  scope          TEXT NOT NULL DEFAULT '',
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
);

CREATE INDEX IF NOT EXISTS analytics_reports_user_idx
  ON analytics_reports (user_id, confirmed_at DESC NULLS LAST, created_at DESC);

ALTER TABLE diagnostic_scores ADD COLUMN IF NOT EXISTS report_id UUID;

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

CREATE UNIQUE INDEX IF NOT EXISTS diagnostic_scores_report_id_uidx
  ON diagnostic_scores (report_id)
  WHERE report_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS topic_performance (
  user_id VARCHAR(255) NOT NULL,
  topic VARCHAR(200) NOT NULL,
  section_key VARCHAR(40),
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_practiced TIMESTAMPTZ,
  PRIMARY KEY (user_id, topic)
);

CREATE TABLE IF NOT EXISTS ai_recommendations (
  rec_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(255) NOT NULL,
  metrics_hash TEXT NOT NULL,
  insights JSONB NOT NULL DEFAULT '[]'::jsonb,
  actions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ai_recommendations_user_idx
  ON ai_recommendations (user_id, created_at DESC);

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS journal_entries JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS study_day_todos JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS baseline_unknown BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS anki_status VARCHAR(20) NOT NULL DEFAULT 'selected';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weak_sections_unknown BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS resources_undecided BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_study_start_min INTEGER;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_study_end_min INTEGER;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS study_calendar_events JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS resource_other_detail TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS google_calendar_oauth_states (
  state TEXT PRIMARY KEY,
  user_id VARCHAR(255) NOT NULL,
  return_path TEXT NOT NULL,
  onboarding_step INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS google_calendar_oauth_states_user_idx
  ON google_calendar_oauth_states (user_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS onboarding_drafts (
  user_id VARCHAR(255) PRIMARY KEY,
  current_step INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  completed BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

UPDATE profiles
SET onboarding_complete = TRUE
WHERE onboarding_complete = FALSE
  AND COALESCE(name, '') <> ''
  AND COALESCE(study_status, '') <> ''
  AND exam_date IS NOT NULL
  AND jsonb_typeof(resources) = 'array'
  AND jsonb_array_length(resources) > 0
  AND jsonb_typeof(anki_decks) = 'array'
  AND jsonb_array_length(anki_decks) > 0
  AND jsonb_typeof(weak_sections) = 'array'
  AND jsonb_array_length(weak_sections) > 0;
