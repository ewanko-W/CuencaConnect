import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bestOffset, measureClockOffset, offsetFromSample } from './clock'
import { useShownTiming } from './hooks'
import {
  currentClockOffset,
  flushTiming,
  logTiming,
  logTimingOnce,
  PENDING_KEY,
  refreshTiming,
  resetTimingForTests,
  type TimingRow,
  type TimingTransport,
} from './logger'
import { NewIdTracker } from './newIds'
import { readTestSettings, saveTestSettings } from './settings'

/** A fake server: clock 5 s ahead of the device, 100 ms round trip. */
function fakeTransport(options: { enabled?: boolean; fail?: () => Error | null } = {}) {
  const rows: TimingRow[] = []
  const transport: TimingTransport = {
    readEnabled: vi.fn(async () => options.enabled ?? true),
    serverNow: vi.fn(async () => Date.now() + 5000),
    log: vi.fn(async (row: TimingRow) => {
      const error = options.fail?.()
      if (error) throw error
      rows.push(row)
    }),
  }
  return { transport, rows }
}

beforeEach(() => {
  localStorage.clear()
  resetTimingForTests(fakeTransport({ enabled: false }).transport)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('clock offset (midpoint method)', () => {
  it('is the server time minus the midpoint of send and receive', () => {
    // Sent at 1000, received at 1200 (round trip 200), server said 6150.
    expect(offsetFromSample({ sentAt: 1000, serverAt: 6150, receivedAt: 1200 })).toEqual({ offsetMs: 5050, roundTripMs: 200 })
    // A device clock ahead of the server gives a negative offset.
    expect(offsetFromSample({ sentAt: 10_000, serverAt: 7_040, receivedAt: 10_080 })).toEqual({ offsetMs: -3000, roundTripMs: 80 })
  })

  it('keeps the sample with the shortest round trip', () => {
    expect(
      bestOffset([
        { sentAt: 0, serverAt: 600, receivedAt: 400 }, // 400 ms
        { sentAt: 1000, serverAt: 1550, receivedAt: 1100 }, // 100 ms: offset 500
        { sentAt: 2000, serverAt: NaN, receivedAt: 2010 }, // unusable
      ]),
    ).toEqual({ offsetMs: 500, roundTripMs: 100 })
    expect(bestOffset([])).toBeNull()
  })

  it('takes three samples from the server', async () => {
    let t = 0
    const now = () => (t += 50) // each reading advances 50 ms
    const server = vi.fn(async () => t + 1000)
    expect(await measureClockOffset(server, 3, now)).toEqual({ offsetMs: 975, roundTripMs: 50 })
    expect(server).toHaveBeenCalledTimes(3)
  })
})

describe('timing logger', () => {
  it('sends nothing and calls nothing while the log is off', async () => {
    const { transport } = fakeTransport({ enabled: false })
    resetTimingForTests(transport)
    await refreshTiming()
    logTiming({ subjectType: 'report', event: 'report_send_tapped', clientRef: 'c1' })
    expect(logTimingOnce('k', { subjectType: 'alert', event: 'alert_shown_in_app', subjectId: 'a1' })).toBe(false)
    await flushTiming()
    expect(transport.serverNow).not.toHaveBeenCalled()
    expect(transport.log).not.toHaveBeenCalled()
    expect(localStorage.getItem(PENDING_KEY)).toBeNull()
  })

  it('corrects the time to server time and sends the round trip, label, and network', async () => {
    const { transport, rows } = fakeTransport()
    resetTimingForTests(transport)
    saveTestSettings({ deviceLabel: 'Phone A', network: 'cellular' })
    await refreshTiming()
    const offset = currentClockOffset()
    expect(offset?.offsetMs).toBeGreaterThan(4900)
    expect(offset?.offsetMs).toBeLessThan(5100)

    logTiming({ subjectType: 'report', event: 'report_send_failed', clientRef: 'c1', queuedOffline: true, errorType: 'offline', at: 1_000_000 })
    await flushTiming()
    expect(rows).toEqual([
      {
        p_subject_type: 'report',
        p_event: 'report_send_failed',
        p_subject_id: null,
        p_client_ref: 'c1',
        p_client_at: new Date(1_000_000 + offset!.offsetMs).toISOString(),
        p_round_trip_ms: offset!.roundTripMs,
        p_device_label: 'Phone A',
        p_network: 'cellular',
        p_queued_offline: true,
        p_details: { error_type: 'offline' },
      },
    ])
  })

  it('keeps events until the clock is measured, and after a connection failure', async () => {
    let offline = true
    const { transport, rows } = fakeTransport({ fail: () => (offline ? new Error('Failed to fetch') : null) })
    resetTimingForTests(transport, { enabled: true }) // known on from an earlier visit; clock not measured yet
    logTiming({ subjectType: 'report', event: 'report_send_tapped', clientRef: 'c1', at: 1000 })
    await flushTiming()
    expect(transport.log).not.toHaveBeenCalled()

    await refreshTiming() // clock measured, but the upload fails
    expect(transport.log).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toHaveLength(1)

    offline = false
    await refreshTiming({ resync: true }) // reconnected
    expect(rows.map((r) => r.p_event)).toEqual(['report_send_tapped'])
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toHaveLength(0)
  })

  it('sends the report type with report events only', async () => {
    const { transport, rows } = fakeTransport()
    resetTimingForTests(transport)
    await refreshTiming()
    logTiming({ subjectType: 'report', event: 'report_send_tapped', clientRef: 'c1', reportType: 'community_issue' })
    logTiming({ subjectType: 'alert', event: 'alert_shown_in_app', subjectId: 'a1', reportType: 'emergency' })
    logTiming({ subjectType: 'report', event: 'report_sent', subjectId: 'r1' })
    await vi.waitFor(() => expect(rows).toHaveLength(3))
    expect(rows.map((r) => [r.p_event, r.p_report_type])).toEqual([
      ['report_send_tapped', 'community_issue'],
      ['alert_shown_in_app', undefined],
      ['report_sent', undefined],
    ])
  })

  it('drops an event the server rejects instead of retrying it forever', async () => {
    const { transport } = fakeTransport({ fail: () => new Error('new row violates check constraint') })
    resetTimingForTests(transport)
    await refreshTiming()
    logTiming({ subjectType: 'report', event: 'report_sent', subjectId: 'r1' })
    await flushTiming()
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toHaveLength(0)
  })

  it('logs a "once" event only the first time on this device', async () => {
    const { transport, rows } = fakeTransport()
    resetTimingForTests(transport)
    await refreshTiming()
    const input = { subjectType: 'alert', event: 'alert_shown_in_app', subjectId: 'a1' } as const
    expect(logTimingOnce('alert_shown_in_app:a1', input)).toBe(true)
    expect(logTimingOnce('alert_shown_in_app:a1', input)).toBe(false)
    await flushTiming()
    expect(rows).toHaveLength(1)
  })

  it('never throws, even when storage fails', async () => {
    const { transport } = fakeTransport()
    resetTimingForTests(transport)
    await refreshTiming()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => logTiming({ subjectType: 'report', event: 'report_sent', subjectId: 'r1' })).not.toThrow()
  })
})

describe('test settings', () => {
  it('remembers the device label (40 characters) and network', () => {
    expect(readTestSettings()).toEqual({ deviceLabel: '', network: 'unknown' })
    saveTestSettings({ deviceLabel: 'x'.repeat(50), network: 'wifi' })
    expect(readTestSettings()).toEqual({ deviceLabel: 'x'.repeat(40), network: 'wifi' })
  })
})

describe('items shown after a live update', () => {
  it('ignores the first list and lists other than live updates, and counts each id once', () => {
    const tracker = new NewIdTracker()
    expect(tracker.observe(['a'], true)).toEqual([]) // baseline, even if live
    expect(tracker.observe(['a', 'b'], false)).toEqual([]) // e.g. a filter change
    expect(tracker.observe(['a', 'b', 'c'], true)).toEqual(['c'])
    expect(tracker.observe(['c', 'a'], true)).toEqual([])
    expect(tracker.observe(['d', 'd'], true)).toEqual(['d'])
  })

  it('useShownTiming logs once per item after the screen is drawn', async () => {
    const { transport, rows } = fakeTransport()
    resetTimingForTests(transport)
    await refreshTiming()
    const live = { current: false }
    const { rerender } = renderHook(({ ids }) => useShownTiming(ids, live, 'report_shown_on_dashboard', 'report'), {
      initialProps: { ids: null as string[] | null },
    })
    rerender({ ids: ['r1'] }) // page opened
    live.current = true
    rerender({ ids: ['r1', 'r2'] }) // Realtime: r2 is new
    expect(live.current).toBe(false)
    live.current = true
    rerender({ ids: ['r1', 'r2'] })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      await flushTiming()
    })
    expect(rows.map((r) => [r.p_event, r.p_subject_id])).toEqual([['report_shown_on_dashboard', 'r2']])
  })
})
