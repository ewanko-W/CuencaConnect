import type { GpsTestReport } from './adminApi'
import {
  REPORT_INTERVALS,
  type AlertDeviceRow,
  type IntervalName,
  type ReportTrial,
  type ReportTypeFilter,
  type SummaryRow,
  type TransmissionRow,
} from './analysis'
import { isoTime, secondsCell, toCsv } from './csv'

/**
 * CSV files for the Chapter III analysis. Column names are fixed English
 * identifiers (the same in both languages) so spreadsheets and formulas keep
 * working; times are ISO 8601 (UTC) and intervals are seconds.
 */
const INTERVAL_IDS: Record<IntervalName, string> = {
  sendToStored: 'send_to_stored',
  storedToDashboard: 'stored_to_dashboard',
  sendToDashboard: 'send_to_dashboard',
  storedToBanner: 'stored_to_critical_banner',
  createdToPush: 'alert_created_to_push_sent',
  createdToShown: 'alert_created_to_shown',
}

export function intervalId(interval: IntervalName): string {
  return INTERVAL_IDS[interval]
}

const round = (value: number | null, digits: number) =>
  value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits

/**
 * reportType is the Report Type filter of the page: report intervals are for
 * that type; alert intervals are never filtered (the column says "all").
 */
export function summaryCsv(rows: readonly SummaryRow[], excludedQueued: number, reportType: ReportTypeFilter = 'all'): string {
  return toCsv(
    ['report_type', 'interval', 'network', 'n', 'mean_s', 'sd_s', 'min_s', 'max_s', 'queued_trials_excluded'],
    rows.map((r) => [
      (REPORT_INTERVALS as readonly IntervalName[]).includes(r.interval) ? reportType : 'all',
      intervalId(r.interval),
      r.network,
      r.n,
      round(r.mean, 3),
      round(r.sd, 3),
      secondsCell(r.min),
      secondsCell(r.max),
      (REPORT_INTERVALS as readonly IntervalName[]).includes(r.interval) ? excludedQueued : null,
    ]),
  )
}

export function reportsCsv(trials: readonly ReportTrial[]): string {
  return toCsv(
    [
      'trial', 'report_id', 'report_type', 'device_label', 'network', 'result', 'error_type', 'queued_offline', 'delivered_later',
      'send_tapped_at', 'report_sent_at', 'stored_at', 'shown_on_dashboard_at', 'critical_banner_at', 'critical_push_at',
      'send_to_stored_s', 'stored_to_dashboard_s', 'send_to_dashboard_s', 'stored_to_critical_banner_s',
    ],
    trials.map((t, i) => [
      i + 1, t.reportId, t.reportType, t.device, t.network, t.outcome, t.errorType, t.queued, t.deliveredLater,
      isoTime(t.tappedAt), isoTime(t.sentAt), isoTime(t.storedAt), isoTime(t.dashboardAt), isoTime(t.bannerAt), isoTime(t.pushAt),
      secondsCell(t.sendToStored), secondsCell(t.storedToDashboard), secondsCell(t.sendToDashboard), secondsCell(t.storedToBanner),
    ]),
  )
}

export function alertsCsv(rows: readonly AlertDeviceRow[]): string {
  return toCsv(
    ['alert_id', 'device_label', 'network', 'created_at', 'push_sent_at', 'shown_at', 'created_to_push_sent_s', 'created_to_shown_s'],
    rows.map((r) => [
      r.alertId, r.device, r.network, isoTime(r.createdAt), isoTime(r.pushAt), isoTime(r.shownAt),
      secondsCell(r.createdToPush), secondsCell(r.createdToShown),
    ]),
  )
}

export function transmissionCsv(rows: readonly TransmissionRow[]): string {
  return toCsv(
    ['network', 'attempts', 'successes', 'failures', 'queued_offline', 'delivered_later', 'no_result', 'success_rate_percent'],
    rows.map((r) => [
      r.network, r.attempts, r.successes, r.failures, r.queued, r.deliveredLater, r.noResult,
      r.successRate === null ? null : round(r.successRate * 100, 2),
    ]),
  )
}

/** GPS Localization Test: the reference coordinates are filled in by the testers. */
export function gpsCsv(reports: readonly GpsTestReport[]): string {
  return toCsv(
    ['report_id', 'report_type', 'created_at', 'device_label', 'network', 'lat', 'lng', 'gps_accuracy_m', 'location_source', 'barangay',
     'reference_lat', 'reference_lng'],
    reports.map((r) => [
      r.report_id, r.report_type, r.created_at, r.device_label, r.network, r.lat, r.lng, r.gps_accuracy_m, r.location_source, r.barangay_name,
      null, null,
    ]),
  )
}

/** "cuencaconnect-timing-reports-2026-12-09.csv" */
export function csvFileName(table: string, now: Date = new Date()): string {
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return `cuencaconnect-timing-${table}-${day}.csv`
}
