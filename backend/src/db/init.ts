import { readFileSync } from 'fs'
import { join } from 'path'
import { createPool } from '../lib/db'
import { config } from '../config'

async function initDb(): Promise<void> {
  const connectionString = config.databaseUrlUnpooled || config.databaseUrl
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL is required to initialize the database')
  }

  const pool = createPool(connectionString)
  console.log('Initializing Neon database...')

  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8')
  await pool.query(schema)

  const tables = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN (
         'users', 'profiles', 'study_plans', 'diagnostic_scores', 'progress_logs',
         'practice_attempts', 'practice_attempt_items', 'review_sessions',
         'review_item_attempts', 'error_log_entries', 'srs_cards',
         'google_calendar_connections',
         'google_calendar_oauth_states', 'onboarding_drafts',
         'local_accounts', 'local_sessions',
         'analytics_reports', 'topic_performance', 'ai_recommendations'
       )
     ORDER BY table_name`,
  )

  for (const row of tables.rows) {
    console.log(`✓ ${row.table_name} table ready`)
  }

  console.log(`\n✅ Database initialized — ${tables.rows.length} tables found`)
  await pool.end()
}

initDb().catch((err) => {
  console.error('❌ DB init failed:', err)
  process.exit(1)
})
