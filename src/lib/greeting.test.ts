import { describe, expect, it } from 'vitest'
import { dayPeriod, manilaHour } from './greeting'

describe('dayPeriod (Manila time)', () => {
  it.each([
    ['2026-12-04T20:00:00Z', 4, 'morning'], // 4:00 AM in Manila
    ['2026-12-05T03:59:00Z', 11, 'morning'],
    ['2026-12-05T04:00:00Z', 12, 'afternoon'],
    ['2026-12-05T09:59:00Z', 17, 'afternoon'],
    ['2026-12-05T10:00:00Z', 18, 'evening'],
    ['2026-12-05T16:00:00Z', 0, 'evening'], // midnight
    ['2026-12-05T19:59:00Z', 3, 'evening'],
  ] as const)('%s is hour %i, %s', (iso, hour, period) => {
    const now = new Date(iso)
    expect(manilaHour(now)).toBe(hour)
    expect(dayPeriod(now)).toBe(period)
  })
})
