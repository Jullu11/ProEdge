import { isBackendApiEnabled } from './api'

export function startGoogleSignIn(): void {
  if (!isBackendApiEnabled()) {
    throw new Error('Start the API to use Continue with Google.')
  }
  window.location.assign('/api/auth/google/start')
}

export async function consumeGoogleTicket(
  ticket: string,
): Promise<{ email: string; name: string; token: string }> {
  const res = await fetch('/api/auth/google/ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket }),
  })
  const data = (await res.json()) as {
    email?: string
    name?: string
    token?: string
    error?: string
  }
  if (!res.ok || !data.email || !data.token) {
    throw new Error(data.error || 'Google sign-in failed')
  }
  return {
    email: data.email,
    name: data.name || data.email,
    token: data.token,
  }
}
