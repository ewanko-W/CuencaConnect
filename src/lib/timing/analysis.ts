/**
 * Turns the timing log into the Chapter III tables: one row per report
 * trial and per alert and device, the transmission counts per network, and
 * summary statistics (n, mean, sample standard deviation, minimum,
 * maximum) per interval. All times are server times in milliseconds:
 * client events use their corrected client_at, server events server_at.
 */
import type { ReportType } from '../reports/types'

export type TimingNetwork = 'wifi' | 'cellular' | 'unknown'
export type TrialErrorType = 'offline' | 'network' | 'rule' | 'unknown'
const ERROR_TYPES: readonly string[] = ['offline', 'network', 'rule', 'unknown']

/** One row of public.timing_events. */
export interface TimingEventRow {
  id: number
  subject_type: 'report' | 'alert'
  subject_id: string | null
  client_ref: string | null
  event: string
  client_at: string | null
  server_at: string
  round_trip_ms: number | null
  device_label: string | null
  network: TimingNetwork
  queued_offline: boolean
  user_role: string | null
  details: { error_type?: string } | null
  /** Reports only; null for events recorded before the two report types. */
  report_type?: ReportType | null
}

export function eventTime(row: TimingEventRow): number {
  return Date.parse(row.client_at ?? row.server_at)
}

const earliest = (a: number | null, b: number) => (a === null || b < a ? b : a)

/** Seconds from a to b, or null when either is missing. */
export function seconds(from: number | null, to: number | null): number | null {
  return from === null || to === null ? null : (to - from) / 1000
}

export type TrialOutcome = 'sent' | 'queued' | 'failed' | 'no_result'

export interface ReportTrial {
  key: string
  reportId: string | null
  clientRef: string | null
  /** Emergency or Community Issue; null when no event of the trial recorded it. */
  reportType: ReportType | null
  device: string | null
  network: TimingNetwork
  tappedAt: number | null
  sentAt: number | null
  storedAt: number | null
  dashboardAt: number | null
  bannerAt: number | null
  pushAt: number | null
  /** The report went to the outbox (offline or a connection failure). */
  queued: boolean
  /** A queued report that was delivered later. */
  deliveredLater: boolean
  errorType: TrialErrorType | null
  outcome: TrialOutcome
  sendToStored: number | null
  storedToDashboard: number | null
  sendToDashboard: number | null
  storedToBanner: number | null
}

/** One row per report trial, joined by client_ref (tap, outcome, stored) and report id (shown). */
export function buildReportTrials(rows: readonly TimingEventRow[]): ReportTrial[] {
  const reportRows = rows.filter((r) => r.subject_type === 'report')
  const refOfReport = new Map<string, string>()
  for (const r of reportRows) if (r.subject_id && r.client_ref) refOfReport.set(r.subject_id, r.client_ref)

  const trials = new Map<string, ReportTrial & { order: number }>()
  const trialFor = (r: TimingEventRow) => {
    const ref = r.client_ref ?? (r.subject_id ? refOfReport.get(r.subject_id) : undefined) ?? null
    const key = ref ? `ref:${ref}` : r.subject_id ? `id:${r.subject_id}` : `row:${r.id}`
    let trial = trials.get(key)
    if (!trial) {
      trial = {
        key,
        order: r.id,
        reportId: null,
        clientRef: ref,
        reportType: null,
        device: null,
        network: 'unknown',
        tappedAt: null,
        sentAt: null,
        storedAt: null,
        dashboardAt: null,
        bannerAt: null,
        pushAt: null,
        queued: false,
        deliveredLater: false,
        errorType: null,
        outcome: 'no_result',
        sendToStored: null,
        storedToDashboard: null,
        sendToDashboard: null,
        storedToBanner: null,
      }
      trials.set(key, trial)
    }
    return trial
  }

  for (const r of [...reportRows].sort((a, b) => a.id - b.id)) {
    const trial = trialFor(r)
    const at = eventTime(r)
    if (r.subject_id) trial.reportId ??= r.subject_id
    if (r.report_type) trial.reportType ??= r.report_type
    switch (r.event) {
      case 'report_send_tapped':
        trial.tappedAt = earliest(trial.tappedAt, at)
        trial.device = r.device_label
        trial.network = r.network
        if (r.queued_offline) trial.queued = true
        break
      case 'report_sent':
        trial.sentAt = earliest(trial.sentAt, at)
        if (r.queued_offline) trial.deliveredLater = true
        break
      case 'report_send_failed':
        trial.errorType = ERROR_TYPES.includes(r.details?.error_type ?? '') ? (r.details!.error_type as TrialErrorType) : 'unknown'
        if (r.queued_offline) trial.queued = true
        break
      case 'report_stored':
        trial.storedAt = earliest(trial.storedAt, at)
        break
      case 'report_shown_on_dashboard':
        trial.dashboardAt = earliest(trial.dashboardAt, at)
        break
      case 'critical_banner_shown':
        trial.bannerAt = earliest(trial.bannerAt, at)
        break
      case 'push_sent':
        trial.pushAt = earliest(trial.pushAt, at)
        break
    }
  }

  return [...trials.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...trial }) => {
      if (trial.queued || trial.deliveredLater) {
        trial.queued = true
        trial.outcome = 'queued'
      } else if (trial.sentAt !== null) trial.outcome = 'sent'
      else if (trial.errorType !== null) trial.outcome = 'failed'
      else if (trial.storedAt !== null) trial.outcome = 'sent' // stored, but the reply was not logged
      trial.sendToStored = seconds(trial.tappedAt, trial.storedAt)
      trial.storedToDashboard = seconds(trial.storedAt, trial.dashboardAt)
      trial.sendToDashboard = seconds(trial.tappedAt, trial.dashboardAt)
      trial.storedToBanner = seconds(trial.storedAt, trial.bannerAt)
      return trial
    })
}

export type ReportTypeFilter = ReportType | 'all'

/** Trials of one report type; 'all' also keeps trials without a recorded type. */
export function filterTrialsByType(trials: readonly ReportTrial[], type: ReportTypeFilter): ReportTrial[] {
  return type === 'all' ? [...trials] : trials.filter((t) => t.reportType === type)
}

export interface AlertDeviceRow {
  alertId: string
  device: string | null
  network: TimingNetwork
  createdAt: number | null
  pushAt: number | null
  shownAt: number | null
  createdToPush: number | null
  createdToShown: number | null
}

/** One row per alert and device that showed it (one row with no device when none did). */
export function buildAlertRows(rows: readonly TimingEventRow[]): AlertDeviceRow[] {
  const alerts = new Map<string, { order: number; createdAt: number | null; pushAt: number | null }>()
  const shown = new Map<string, Map<string, { device: string | null; network: TimingNetwork; at: number }>>()
  for (const r of [...rows].sort((a, b) => a.id - b.id)) {
    if (r.subject_type !== 'alert' || !r.subject_id) continue
    const alert = alerts.get(r.subject_id) ?? { order: r.id, createdAt: null, pushAt: null }
    alerts.set(r.subject_id, alert)
    const at = eventTime(r)
    if (r.event === 'alert_created') alert.createdAt = earliest(alert.createdAt, at)
    if (r.event === 'push_sent') alert.pushAt = earliest(alert.pushAt, at)
    if (r.event === 'alert_shown_in_app') {
      const devices = shown.get(r.subject_id) ?? new Map()
      shown.set(r.subject_id, devices)
      const key = `${r.device_label ?? ''}|${r.network}`
      const prev = devices.get(key)
      if (!prev || at < prev.at) devices.set(key, { device: r.device_label, network: r.network, at })
    }
  }
  const result: AlertDeviceRow[] = []
  for (const [alertId, alert] of [...alerts.entries()].sort((a, b) => a[1].order - b[1].order)) {
    const base = {
      alertId,
      createdAt: alert.createdAt,
      pushAt: alert.pushAt,
      createdToPush: seconds(alert.createdAt, alert.pushAt),
    }
    const devices = [...(shown.get(alertId)?.values() ?? [])].sort((a, b) => a.at - b.at)
    if (devices.length === 0) {
      result.push({ ...base, device: null, network: 'unknown', shownAt: null, createdToShown: null })
    }
    for (const d of devices) {
      result.push({ ...base, device: d.device, network: d.network, shownAt: d.at, createdToShown: seconds(alert.createdAt, d.at) })
    }
  }
  return result
}

export interface TransmissionRow {
  network: TimingNetwork
  attempts: number
  successes: number
  failures: number
  queued: number
  deliveredLater: number
  noResult: number
  /** successes / attempts, from 0 to 1 (null without attempts). */
  successRate: number | null
}

/**
 * Data Transmission Test: every tap of Send is an attempt; a success is a
 * report delivered at once (not through the outbox). Failures include
 * queued reports (even if delivered later), rule refusals, and taps with
 * no logged result.
 */
export function transmissionByNetwork(trials: readonly ReportTrial[]): TransmissionRow[] {
  const order: TimingNetwork[] = ['wifi', 'cellular', 'unknown']
  return order
    .map((network) => {
      const attempts = trials.filter((t) => t.tappedAt !== null && t.network === network)
      const successes = attempts.filter((t) => t.outcome === 'sent').length
      return {
        network,
        attempts: attempts.length,
        successes,
        failures: attempts.length - successes,
        queued: attempts.filter((t) => t.queued).length,
        deliveredLater: attempts.filter((t) => t.deliveredLater).length,
        noResult: attempts.filter((t) => t.outcome === 'no_result').length,
        successRate: attempts.length ? successes / attempts.length : null,
      }
    })
    .filter((row) => row.attempts > 0 || row.network !== 'unknown')
}

export interface Summary {
  n: number
  mean: number | null
  /** Sample standard deviation (n - 1); null when n < 2. */
  sd: number | null
  min: number | null
  max: number | null
}

export function summarize(values: readonly number[]): Summary {
  const n = values.length
  if (n === 0) return { n, mean: null, sd: null, min: null, max: null }
  const mean = values.reduce((sum, v) => sum + v, 0) / n
  const sd = n < 2 ? null : Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (n - 1))
  return { n, mean, sd, min: Math.min(...values), max: Math.max(...values) }
}

export type IntervalName =
  | 'sendToStored'
  | 'storedToDashboard'
  | 'sendToDashboard'
  | 'storedToBanner'
  | 'createdToPush'
  | 'createdToShown'

export const REPORT_INTERVALS = ['sendToStored', 'storedToDashboard', 'sendToDashboard', 'storedToBanner'] as const
export const ALERT_INTERVALS = ['createdToPush', 'createdToShown'] as const

export interface SummaryRow extends Summary {
  interval: IntervalName
  network: TimingNetwork | 'all'
}

/**
 * Summary per interval, for all trials and per network. Report trials that
 * went through the outbox are excluded (their time includes being offline);
 * they are counted by excludedQueued. Alert networks are the showing device's.
 */
export function summaryRows(
  trials: readonly ReportTrial[],
  alerts: readonly AlertDeviceRow[],
): { rows: SummaryRow[]; excludedQueued: number } {
  const timed = trials.filter((t) => !t.queued)
  const rows: SummaryRow[] = []
  const add = <T extends { network: TimingNetwork }>(interval: IntervalName, items: readonly T[], pick: (item: T) => number | null) => {
    for (const network of ['all', 'wifi', 'cellular'] as const) {
      const values = items
        .filter((item) => network === 'all' || item.network === network)
        .map(pick)
        .filter((v): v is number => v !== null)
      if (network === 'all' || values.length > 0) rows.push({ interval, network, ...summarize(values) })
    }
  }
  for (const interval of REPORT_INTERVALS) add(interval, timed, (t) => t[interval])
  // Push time does not depend on the showing device: one value per alert.
  const perAlert = [...new Map(alerts.map((a) => [a.alertId, a])).values()].map((a) => ({ ...a, network: 'unknown' as const }))
  add('createdToPush', perAlert, (a) => a.createdToPush)
  add('createdToShown', alerts, (a) => a.createdToShown)
  return { rows, excludedQueued: trials.length - timed.length }
}
