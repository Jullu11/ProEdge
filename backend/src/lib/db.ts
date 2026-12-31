import { Pool, type PoolClient, type QueryResultRow } from 'pg'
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

export type DbClient = {
  query<T extends QueryResultRow = QueryResultRow>(sql: string, binds?: unknown[]): Promise<T[]>
  queryOne<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    binds?: unknown[],
  ): Promise<T | null>
  execute(sql: string, binds?: unknown[]): Promise<void>
}

function clientFrom(queryable: Pool | PoolClient): DbClient {
  return {
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, binds: unknown[] = []) {
      const result = await queryable.query<T>(sql, binds)
      return result.rows
    },
    async queryOne<T extends QueryResultRow = QueryResultRow>(sql: string, binds: unknown[] = []) {
      const result = await queryable.query<T>(sql, binds)
      return result.rows[0] ?? null
    },
    async execute(sql: string, binds: unknown[] = []) {
      await queryable.query(sql, binds)
    },
  } as DbClient
}

const poolClient = clientFrom(pool)

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  binds: unknown[] = [],
): Promise<T[]> {
  return poolClient.query<T>(sql, binds)
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  binds: unknown[] = [],
): Promise<T | null> {
  return poolClient.queryOne<T>(sql, binds)
}

export async function execute(sql: string, binds: unknown[] = []): Promise<void> {
  await poolClient.execute(sql, binds)
}

export async function withTransaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(clientFrom(client))
    await client.query('COMMIT')
    return result
  } catch (err) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Keep the original error if rollback also fails.
    }
    throw err
  } finally {
    client.release()
  }
}

export async function closePool(): Promise<void> {
  await pool.end()
}

export { createPool }
