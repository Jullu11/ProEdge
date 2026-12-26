import { Pool, type QueryResultRow } from 'pg'
import { config } from '../config'

function createPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    max: 10,
    ssl: connectionString.includes('sslmode=require')
      ? { rejectUnauthorized: false }
      : undefined,
  })
}

const pool = createPool(config.databaseUrl)

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  binds: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(sql, binds)
  return result.rows
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  binds: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(sql, binds)
  return rows[0] ?? null
}

export async function execute(sql: string, binds: unknown[] = []): Promise<void> {
  await pool.query(sql, binds)
}

export async function closePool(): Promise<void> {
  await pool.end()
}

export { createPool }
