import { createHash, pbkdf2 as pbkdf2Cb, randomBytes, timingSafeEqual } from 'crypto'
import { promisify } from 'util'
import { execute, queryOne } from './db'

const pbkdf2 = promisify(pbkdf2Cb)
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const PBKDF2_ITERATIONS = 120_000
const PBKDF2_KEYLEN = 32

export type LocalAccount = {
  email: string
  name: string
  passwordHash: string | null
  passwordSalt: string | null
  provider: 'password' | 'google'
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export async function hashPassword(
  password: string,
  saltHex?: string,
): Promise<{ salt: string; hash: string }> {
  const salt = saltHex ?? randomBytes(16).toString('hex')
  const derived = await pbkdf2(
    password,
    Buffer.from(salt, 'hex'),
    PBKDF2_ITERATIONS,
    PBKDF2_KEYLEN,
    'sha256',
  )
  return { salt, hash: derived.toString('hex') }
}

export async function verifyPassword(
  password: string,
  salt: string,
  hash: string,
): Promise<boolean> {
  const next = await hashPassword(password, salt)
  const a = Buffer.from(next.hash, 'hex')
  const b = Buffer.from(hash, 'hex')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export async function ensureLocalAuthSchema(): Promise<void> {
  await execute(`
    CREATE TABLE IF NOT EXISTS local_accounts (
      email          VARCHAR(255) PRIMARY KEY,
      name           VARCHAR(255) NOT NULL,
      password_hash  TEXT,
      password_salt  TEXT,
      provider       VARCHAR(20) NOT NULL DEFAULT 'password',
      created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS local_sessions (
      token_hash  TEXT PRIMARY KEY,
      email       VARCHAR(255) NOT NULL REFERENCES local_accounts(email) ON DELETE CASCADE,
      expires_at  TIMESTAMPTZ NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS local_sessions_email_idx
      ON local_sessions (email, expires_at DESC)
  `)
}

function mapAccount(row: Record<string, unknown> | null): LocalAccount | null {
  if (!row) return null
  return {
    email: String(row.email),
    name: String(row.name),
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    passwordSalt: row.password_salt ? String(row.password_salt) : null,
    provider: row.provider === 'google' ? 'google' : 'password',
  }
}

export async function getLocalAccount(email: string): Promise<LocalAccount | null> {
  const row = await queryOne<Record<string, unknown>>(
    `SELECT email, name, password_hash, password_salt, provider
     FROM local_accounts WHERE email = $1`,
    [normalizeEmail(email)],
  )
  return mapAccount(row)
}

export async function upsertLocalAccount(account: {
  email: string
  name: string
  passwordHash?: string | null
  passwordSalt?: string | null
  provider?: 'password' | 'google'
  overwrite?: boolean
}): Promise<LocalAccount> {
  const email = normalizeEmail(account.email)
  const existing = await getLocalAccount(email)
  if (existing && !account.overwrite) return existing

  await execute(
    `INSERT INTO local_accounts (email, name, password_hash, password_salt, provider)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE SET
       name = EXCLUDED.name,
       password_hash = COALESCE(EXCLUDED.password_hash, local_accounts.password_hash),
       password_salt = COALESCE(EXCLUDED.password_salt, local_accounts.password_salt),
       provider = EXCLUDED.provider,
       updated_at = NOW()`,
    [
      email,
      account.name.trim() || email,
      account.passwordHash ?? null,
      account.passwordSalt ?? null,
      account.provider ?? 'password',
    ],
  )
  const saved = await getLocalAccount(email)
  if (!saved) throw new Error('Failed to save local account')
  return saved
}

export async function createLocalSession(email: string): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await execute(
    `INSERT INTO local_sessions (token_hash, email, expires_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 millisecond'))`,
    [hashSessionToken(token), normalizeEmail(email), SESSION_TTL_MS],
  )
  return token
}

export async function lookupLocalSession(
  token: string,
): Promise<{ email: string; name: string } | null> {
  if (!token || token.length < 32) return null
  const row = await queryOne<{ email: string; name: string }>(
    `SELECT a.email, a.name
     FROM local_sessions s
     JOIN local_accounts a ON a.email = s.email
     WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [hashSessionToken(token)],
  )
  return row ?? null
}

export async function deleteLocalSession(token: string): Promise<void> {
  if (!token) return
  await execute(`DELETE FROM local_sessions WHERE token_hash = $1`, [
    hashSessionToken(token),
  ])
}

export async function updateLocalAccountName(
  email: string,
  name: string,
): Promise<void> {
  await execute(
    `UPDATE local_accounts SET name = $2, updated_at = NOW() WHERE email = $1`,
    [normalizeEmail(email), name.trim()],
  )
}

export async function updateLocalAccountPassword(
  email: string,
  passwordHash: string,
  passwordSalt: string,
): Promise<void> {
  await execute(
    `UPDATE local_accounts
     SET password_hash = $2, password_salt = $3, provider = 'password', updated_at = NOW()
     WHERE email = $1`,
    [normalizeEmail(email), passwordHash, passwordSalt],
  )
}

export function readBearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null
  const match = /^Bearer\s+(\S+)/i.exec(header.trim())
  return match?.[1] ?? null
}

export function isJwtShape(token: string): boolean {
  return token.split('.').length === 3
}
