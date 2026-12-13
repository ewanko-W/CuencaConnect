import { describe, expect, it, vi } from 'vitest'

const names: string[] = []
vi.mock('../supabaseClient', () => {
  const channel = (name: string) => {
    names.push(name)
    const c = { on: () => c, subscribe: () => c }
    return c
  }
  return { supabase: { channel, removeChannel: vi.fn(async () => 'ok') } }
})

describe('subscribeToVerificationChanges', () => {
  it('gives each subscriber its own Realtime channel (sidebar badge and list page together)', async () => {
    const { subscribeToVerificationChanges } = await import('./adminApi')
    const stopBadge = subscribeToVerificationChanges(() => {})
    const stopList = subscribeToVerificationChanges(() => {})
    expect(names).toHaveLength(2)
    expect(new Set(names).size).toBe(2)
    stopBadge()
    stopList()
  })
})
