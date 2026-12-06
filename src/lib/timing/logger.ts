import { useSyncExternalStore } from 'react'
import { isRetryableError } from '../network'
import { supabase } from '../supabaseClient'
import { measureClockOffset, type ClockOffset } from './clock'
import { readTestSettings } from './settings'
import type { ReportType } from '../reports/types'

/**
 * Test timing log (Chapter III). Testers turn it on at /admin/timing; while
 * it is off nothing is sent and the app behaves exactly as before. Logging
 * never blocks, delays, or breaks the app: every call returns at once and
 * every failure is ignored.
 *
 * Each event keeps the local time it happened and is corrected to server
 * time with the clock offset (midpoint method) when it is sent. Events
 * that cannot be sent (no connection, or the clock is not measured yet)
 * wait in localStorage and are sent later, so failures during poor
 * connections are still counted.
 */
export type ClientTimingEvent =
  | 'report_send_tapped'
  | 'report_sent'
  | 'report_send_failed'
  | 'report_shown_on_dashboard'
  | 'critical_banner_shown'
  | 'status_update_shown'
  | 'alert_shown_in_app'

export type TimingErrorType = 'offline' | 'network' | 'rule' | 'unknown'

export interface TimingInput {
  subjectType: 'report' | 'alert'
  event: ClientTimingEvent
  subjectId?: string | null
  /** The report's client_uuid, which joins a tap to its report. */
  clientRef?: string | null
  queuedOffline?: boolean
  errorType?: TimingErrorType
  /** Reports only: Emergency or Community Issue (stored with the event). */
  reportType?: ReportType
  /** Local time of the event (ms); defaults to now. */
  at?: number
}

/** Parameters of public.log_timing_event. */
export interface TimingRow {
  p_subject_type: 'report' | 'alert'
  p_event: ClientTimingEvent
  p_subject_id: string | null
  p_client_ref: string | null
  p_client_at: string
  p_round_trip_ms: number | null
  p_device_label: string | null
  p_network: 'wifi' | 'cellular' | 'unknown'
  p_queued_offline: boolean
  p_details: { error_type: TimingErrorType } | null
  /** Sent only for report events whose type is known. */
  p_report_type?: ReportType
}

export interface TimingTransport {
  readEnabled(): Promise<boolean>
  serverNow(): Promise<number>
  log(row: TimingRow): Promise<void>
}

/** An event waiting to be sent; corrected to server time when it is sent. */
interface PendingEvent {
  row: Omit<TimingRow, 'p_client_at' | 'p_round_trip_ms'>
  localAt: number
}

export const ENABLED_KEY = 'cc.timing.enabled'
export const PENDING_KEY = 'cc.timing.pending'
export const SEEN_KEY = 'cc.timing.seen'
const PENDING_MAX = 200
const SEEN_MAX = 2000

const supabaseTransport: TimingTransport = {
  async readEnabled() {
    if (!supabase) return false
    const { data, error } = await supabase.from('app_settings').select('timing_log_enabled').maybeSingle()
    if (error) throw new Error(error.message)
    return (data as { timing_log_enabled?: boolean } | null)?.timing_log_enabled === true
  },
  async serverNow() {
    if (!supabase) throw new Error('not configured')
    const { data, error } = await supabase.rpc('server_now')
    if (error) throw new Error(error.message)
    return Date.parse(data as string)
  },
  async log(row) {
    if (!supabase) return
    const { error } = await supabase.rpc('log_timing_event', row)
    if (error) throw new Error(error.message)
  },
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = storage()?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    storage()?.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the log is optional.
  }
}

let transport: TimingTransport = supabaseTransport
let enabled = storage()?.getItem(ENABLED_KEY) === '1'
let offset: ClockOffset | null = null
let flushing = false
let syncing: Promise<void> | null = null
const listeners = new Set<() => void>()

function setEnabled(next: boolean): void {
  if (next === enabled) return
  enabled = next
  try {
    if (next) storage()?.setItem(ENABLED_KEY, '1')
    else storage()?.removeItem(ENABLED_KEY)
  } catch {
    // ignore
  }
  listeners.forEach((l) => l())
}

/** Is the timing log on (as last read from the server)? */
export function isTimingEnabled(): boolean {
  return enabled
}

/** React: re-renders when the log is turned on or off. */
export function useTimingEnabled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    isTimingEnabled,
    isTimingEnabled,
  )
}

/** The measured clock offset and round trip (null until measured). */
export function currentClockOffset(): ClockOffset | null {
  return offset
}

/**
 * Reads whether the log is on and, if it is, measures the clock offset
 * (once per session, or again with resync after reconnecting) and sends
 * waiting events. Never throws.
 */
export async function refreshTiming(options: { resync?: boolean } = {}): Promise<void> {
  try {
    setEnabled(await transport.readEnabled())
  } catch {
    // Offline: keep the last known state.
  }
  if (!enabled) return
  if (options.resync) offset = null
  if (!offset) {
    syncing ??= measureClockOffset(() => transport.serverNow())
      .then((measured) => {
        if (measured) offset = measured
      })
      .catch(() => {})
      .finally(() => {
        syncing = null
      })
    await syncing
  }
  await flushTiming()
}

function enqueue(event: PendingEvent): void {
  const queue = readJson<PendingEvent[]>(PENDING_KEY, [])
  queue.push(event)
  writeJson(PENDING_KEY, queue.slice(-PENDING_MAX))
}

/** Sends waiting events in order; stops at the first connection failure. */
export async function flushTiming(): Promise<void> {
  if (flushing || !offset) return
  flushing = true
  try {
    for (;;) {
      const queue = readJson<PendingEvent[]>(PENDING_KEY, [])
      const next = queue[0]
      if (!next || !offset) break
      const row: TimingRow = {
        ...next.row,
        p_client_at: new Date(Math.round(next.localAt + offset.offsetMs)).toISOString(),
        p_round_trip_ms: offset.roundTripMs,
      }
      try {
        await transport.log(row)
      } catch (error) {
        if (isRetryableError(error)) break // keep it for later
        // A rejected event (for example, an invalid value) is dropped.
      }
      const rest = readJson<PendingEvent[]>(PENDING_KEY, [])
      writeJson(PENDING_KEY, rest.slice(1))
    }
  } finally {
    flushing = false
  }
}

/** Records a timing event while the log is on; otherwise does nothing. Never throws. */
export function logTiming(input: TimingInput): void {
  if (!enabled) return
  try {
    const { deviceLabel, network } = readTestSettings()
    enqueue({
      localAt: input.at ?? Date.now(),
      row: {
        p_subject_type: input.subjectType,
        p_event: input.event,
        p_subject_id: input.subjectId ?? null,
        p_client_ref: input.clientRef ?? null,
        p_device_label: deviceLabel.trim() || null,
        p_network: network,
        p_queued_offline: input.queuedOffline ?? false,
        p_details: input.errorType ? { error_type: input.errorType } : null,
        ...(input.subjectType === 'report' && input.reportType ? { p_report_type: input.reportType } : {}),
      },
    })
    void flushTiming()
  } catch {
    // The log is optional.
  }
}

/**
 * Records an event only the first time for this key on this device (for
 * example "report_shown_on_dashboard:<id>"). Returns whether it was logged.
 */
export function logTimingOnce(key: string, input: TimingInput): boolean {
  if (!enabled) return false
  const seen = readJson<string[]>(SEEN_KEY, [])
  if (seen.includes(key)) return false
  seen.push(key)
  writeJson(SEEN_KEY, seen.slice(-SEEN_MAX))
  logTiming(input)
  return true
}

/** Tests: replace the transport and reset all state. */
export function resetTimingForTests(next: TimingTransport = supabaseTransport, options: { enabled?: boolean } = {}): void {
  transport = next
  offset = null
  flushing = false
  syncing = null
  try {
    storage()?.removeItem(PENDING_KEY)
    storage()?.removeItem(SEEN_KEY)
  } catch {
    // ignore
  }
  enabled = false
  setEnabled(options.enabled ?? false)
  if (!options.enabled) {
    try {
      storage()?.removeItem(ENABLED_KEY)
    } catch {
      // ignore
    }
  }
}
