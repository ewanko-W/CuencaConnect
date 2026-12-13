import { describe, expect, it } from 'vitest'
import { supabase } from '../lib/supabaseClient'

/**
 * Tests use mocked data only. Even when a developer has a .env.local that
 * points to a running Supabase stack, the tests must not connect to it
 * (vite.config.ts clears the Supabase settings in test mode).
 */
describe('test isolation', () => {
  it('never creates a real Supabase client', () => {
    expect(import.meta.env.VITE_SUPABASE_URL ?? '').toBe('')
    expect(supabase).toBeNull()
  })
})
