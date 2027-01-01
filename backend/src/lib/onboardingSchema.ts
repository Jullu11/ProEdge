import { execute } from './db'
import { config } from '../config'

/** Production must opt in. Local/dev startup may apply additive onboarding schema. */
export function shouldAutoMigrateOnboardingSchema(
  nodeEnv = config.nodeEnv,
  explicit = process.env.ONBOARDING_SCHEMA_MIGRATE,
): boolean {
  if (explicit === 'true') return true
  if (explicit === 'false') return false
  return nodeEnv !== 'production'
}

export async function ensureOnboardingSchema(): Promise<void> {
  if (!shouldAutoMigrateOnboardingSchema()) {
    console.log(
      'Skipping onboarding schema migration on startup. Set ONBOARDING_SCHEMA_MIGRATE=true to apply it.',
    )
    return
  }

  await execute(`
    CREATE TABLE IF NOT EXISTS google_calendar_oauth_states (
      state TEXT PRIMARY KEY,
      user_id VARCHAR(255) NOT NULL,
      return_path TEXT NOT NULL,
      onboarding_step INTEGER,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      consumed_at TIMESTAMPTZ
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS google_calendar_oauth_states_user_idx
      ON google_calendar_oauth_states (user_id, expires_at DESC)
  `)

  await execute(`
    CREATE TABLE IF NOT EXISTS onboarding_drafts (
      user_id VARCHAR(255) PRIMARY KEY,
      current_step INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 0,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS baseline_unknown BOOLEAN NOT NULL DEFAULT FALSE`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS anki_status VARCHAR(20) NOT NULL DEFAULT 'selected'`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS weak_sections_unknown BOOLEAN NOT NULL DEFAULT FALSE`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS resources_undecided BOOLEAN NOT NULL DEFAULT FALSE`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_study_start_min INTEGER`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS preferred_study_end_min INTEGER`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS study_calendar_events JSONB NOT NULL DEFAULT '[]'::jsonb`)
  await execute(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS resource_other_detail TEXT NOT NULL DEFAULT ''`)

  await execute(`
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
      AND jsonb_array_length(weak_sections) > 0
  `)

  await execute(`
    DELETE FROM google_calendar_oauth_states
    WHERE expires_at <= NOW()
       OR (consumed_at IS NOT NULL AND consumed_at < NOW() - INTERVAL '1 day')
  `)
}
