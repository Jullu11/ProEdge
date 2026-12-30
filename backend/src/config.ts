import dotenv from 'dotenv'
dotenv.config()

const isProd = process.env.NODE_ENV === 'production'

/**
 * In development, missing vars use safe placeholders so `npm run dev` works without copying `.env`.
 * Local demo auth uses a backend session token (see `middleware/auth.ts`).
 * Neon / Gemini calls still need real keys in `.env` to succeed at runtime.
 */
function env(key: string, devFallback?: string): string {
  const value = process.env[key]
  if (value) return value
  if (!isProd && devFallback !== undefined) return devFallback
  throw new Error(`Missing required environment variable: ${key}`)
}

export const config = {
  port: parseInt(process.env.PORT ?? '3001', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigins: JSON.parse(process.env.CORS_ORIGINS ?? '["http://localhost:5173"]') as string[],

  // Kept for older local setups. Authenticated API calls now use session tokens.
  devUserId: process.env.DEV_USER_ID ?? 'dev-user-001',

  auth0: {
    domain: env('AUTH0_DOMAIN', 'dev-placeholder.invalid'),
    audience: env('AUTH0_AUDIENCE', 'https://proedge-api'),
  },

  databaseUrl: env('DATABASE_URL', ''),
  databaseUrlUnpooled: env('DATABASE_URL_UNPOOLED', process.env.DATABASE_URL ?? ''),

  gemini: {
    apiKey: env('GEMINI_API_KEY', 'dev-placeholder-no-gemini'),
  },

  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI ??
      'http://localhost:5173/api/calendar/google/callback',
    frontendOrigin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173',
  },
}
