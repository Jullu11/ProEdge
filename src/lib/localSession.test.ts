import { describe, expect, it } from 'vitest'
import {
  apiAuthHeaders,
  profileStorageKey,
  reviewStorageKey,
  scopedStorageKey,
} from './localSession'

describe('localSession keys', () => {
  it('scopes storage keys to a normalized email', () => {
    expect(scopedStorageKey('proedge-profile-v1', ' Ada@Example.COM ')).toBe(
      'proedge-profile-v1:ada@example.com',
    )
    expect(profileStorageKey('one@proedge.local')).not.toBe(
      profileStorageKey('two@proedge.local'),
    )
    expect(reviewStorageKey('one@proedge.local')).not.toBe(
      reviewStorageKey('two@proedge.local'),
    )
  })

  it('sends the session token instead of an email header', () => {
    const store = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value)
        },
        removeItem: (key: string) => {
          store.delete(key)
        },
      },
    })
    localStorage.setItem(
      'proedge-auth-v1',
      JSON.stringify({
        email: 'ada@example.com',
        name: 'Ada',
        token: 'session-token-abc',
      }),
    )
    expect(apiAuthHeaders()).toEqual({
      Authorization: 'Bearer session-token-abc',
    })
    localStorage.removeItem('proedge-auth-v1')
  })
})
