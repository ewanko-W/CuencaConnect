import { describe, expect, it } from 'vitest'
import { CONSENT_VERSION, friendlyAuthError } from './api'

describe('auth api helpers', () => {
  it('uses the consent version defined in the latest database migration', () => {
    const sql = Object.values(
      import.meta.glob('../../../supabase/migrations/*privacy_notice_v3.sql', { query: '?raw', import: 'default', eager: true }),
    )[0] as string
    expect(sql).toContain(`select '${CONSENT_VERSION}'::text`)
    expect(CONSENT_VERSION).toBe('2026-12-v3')
  })

  it('maps database sign-up failures to a helpful message', () => {
    expect(friendlyAuthError('Database error saving new user')).toMatch(/privacy notice/i)
  })

  it('maps invalid credentials', () => {
    expect(friendlyAuthError('Invalid login credentials')).toBe('Incorrect email or password.')
  })

  it('passes other messages through', () => {
    expect(friendlyAuthError('User already registered')).toBe('User already registered')
  })
})
