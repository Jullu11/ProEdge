import { describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from './passwordHash'

describe('passwordHash', () => {
  it('verifies a matching password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct-horse')
    expect(stored.hash).not.toBe('correct-horse')
    await expect(
      verifyPassword('correct-horse', stored.salt, stored.hash),
    ).resolves.toBe(true)
    await expect(
      verifyPassword('wrong-password', stored.salt, stored.hash),
    ).resolves.toBe(false)
  })
})
