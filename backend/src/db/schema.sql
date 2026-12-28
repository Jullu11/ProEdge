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
