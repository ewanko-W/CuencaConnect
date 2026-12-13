import { describe, expect, it } from 'vitest'
import { buildAlertRows, buildReportTrials, filterTrialsByType, summarize, summaryRows, transmissionByNetwork, type TimingEventRow } from './analysis'
import { toCsv } from './csv'
import { alertsCsv, csvFileName, gpsCsv, reportsCsv, summaryCsv, transmissionCsv } from './exports'

const T0 = Date.parse('2026-12-10T02:00:00.000Z')
let nextId = 1
function ev(partial: Partial<TimingEventRow> & { event: string; at: number; server?: boolean }): TimingEventRow {
  const { at, server, ...rest } = partial
  const iso = new Date(T0 + at).toISOString()
  return {
    id: nextId++,
    subject_type: 'report',
    subject_id: null,
    client_ref: null,
    client_at: server ? null : iso,
    server_at: server ? iso : new Date(T0 + at + 30).toISOString(), // upload delay is ignored for client events
    round_trip_ms: server ? null : 80,
    device_label: null,
    network: 'unknown',
    queued_offline: false,
    user_role: server ? null : 'resident',
    details: null,
    ...rest,
  }
}

// Trials A and B (Wi-Fi) are delivered at once; C (cellular) went through the
// outbox; D was refused by a rule; E has a tap but no result. A is an
// Emergency (from the server), B a Community Issue (from the tap); the
// others were recorded before the report types.
const rows: TimingEventRow[] = [
  ev({ event: 'report_send_tapped', at: 0, client_ref: 'ref-a', device_label: 'Phone A', network: 'wifi' }),
  ev({ event: 'report_stored', at: 800, server: true, subject_id: 'rep-a', client_ref: 'ref-a', report_type: 'emergency' }),
  ev({ event: 'report_sent', at: 1200, subject_id: 'rep-a', client_ref: 'ref-a', device_label: 'Phone A', network: 'wifi' }),
  ev({ event: 'report_shown_on_dashboard', at: 2000, subject_id: 'rep-a', user_role: 'admin', device_label: 'Admin PC' }),
  ev({ event: 'report_shown_on_dashboard', at: 2600, subject_id: 'rep-a', user_role: 'admin', device_label: 'Admin Tablet' }),

  ev({ event: 'report_send_tapped', at: 10_000, client_ref: 'ref-b', device_label: 'Phone A', network: 'wifi', report_type: 'community_issue' }),
  ev({ event: 'report_stored', at: 11_000, server: true, subject_id: 'rep-b', client_ref: 'ref-b' }),
  ev({ event: 'report_sent', at: 11_300, subject_id: 'rep-b', client_ref: 'ref-b' }),
  ev({ event: 'critical_banner_shown', at: 11_500, subject_id: 'rep-b', user_role: 'admin' }),
  ev({ event: 'report_shown_on_dashboard', at: 13_000, subject_id: 'rep-b', user_role: 'admin' }),
  ev({ event: 'push_sent', at: 11_200, server: true, subject_id: 'rep-b' }),

  ev({ event: 'report_send_tapped', at: 20_000, client_ref: 'ref-c', device_label: 'Phone B', network: 'cellular', queued_offline: true }),
  ev({ event: 'report_send_failed', at: 20_010, client_ref: 'ref-c', queued_offline: true, details: { error_type: 'offline' } }),
  ev({ event: 'report_stored', at: 90_000, server: true, subject_id: 'rep-c', client_ref: 'ref-c' }),
  ev({ event: 'report_sent', at: 90_400, subject_id: 'rep-c', client_ref: 'ref-c', queued_offline: true }),
  ev({ event: 'report_shown_on_dashboard', at: 91_000, subject_id: 'rep-c', user_role: 'admin' }),

  ev({ event: 'report_send_tapped', at: 30_000, client_ref: 'ref-d', device_label: 'Phone B', network: 'cellular' }),
  ev({ event: 'report_send_failed', at: 30_500, client_ref: 'ref-d', details: { error_type: 'rule' } }),

  ev({ event: 'report_send_tapped', at: 40_000, client_ref: 'ref-e', device_label: 'Phone B', network: 'cellular' }),

  ev({ event: 'alert_created', at: 50_000, server: true, subject_type: 'alert', subject_id: 'al-1' }),
  ev({ event: 'push_sent', at: 50_400, server: true, subject_type: 'alert', subject_id: 'al-1' }),
  ev({ event: 'alert_shown_in_app', at: 51_000, subject_type: 'alert', subject_id: 'al-1', device_label: 'Phone A', network: 'wifi' }),
  ev({ event: 'alert_shown_in_app', at: 52_500, subject_type: 'alert', subject_id: 'al-1', device_label: 'Phone B', network: 'cellular' }),
  ev({ event: 'alert_created', at: 60_000, server: true, subject_type: 'alert', subject_id: 'al-2' }),
]

describe('report trials and intervals', () => {
  const trials = buildReportTrials(rows)

  it('joins the tap, outcome, stored, and shown events of each report', () => {
    expect(trials.map((t) => [t.reportId, t.device, t.network, t.outcome])).toEqual([
      ['rep-a', 'Phone A', 'wifi', 'sent'],
      ['rep-b', 'Phone A', 'wifi', 'sent'],
      ['rep-c', 'Phone B', 'cellular', 'queued'],
      [null, 'Phone B', 'cellular', 'failed'],
      [null, 'Phone B', 'cellular', 'no_result'],
    ])
  })

  it('computes the intervals in seconds, using the first device that showed the report', () => {
    const [a, b] = trials
    expect([a.sendToStored, a.storedToDashboard, a.sendToDashboard, a.storedToBanner]).toEqual([0.8, 1.2, 2, null])
    expect([b.sendToStored, b.storedToDashboard, b.sendToDashboard, b.storedToBanner]).toEqual([1, 2, 3, 0.5])
    expect(b.pushAt).toBe(T0 + 11_200)
    expect(trials[3].errorType).toBe('rule')
    expect(trials[2]).toMatchObject({ queued: true, deliveredLater: true, errorType: 'offline' })
  })

  it('counts transmission attempts, successes, and failures per network', () => {
    expect(transmissionByNetwork(trials)).toEqual([
      { network: 'wifi', attempts: 2, successes: 2, failures: 0, queued: 0, deliveredLater: 0, noResult: 0, successRate: 1 },
      { network: 'cellular', attempts: 3, successes: 0, failures: 3, queued: 1, deliveredLater: 1, noResult: 1, successRate: 0 },
    ])
  })
})

describe('statistics', () => {
  it('computes n, mean, sample SD (n - 1), minimum, and maximum', () => {
    const s = summarize([2, 4, 4, 4, 5, 5, 7, 9])
    expect(s.n).toBe(8)
    expect(s.mean).toBe(5)
    expect(s.sd).toBeCloseTo(Math.sqrt(32 / 7), 10) // 2.1381
    expect([s.min, s.max]).toEqual([2, 9])
    expect(summarize([1.5])).toEqual({ n: 1, mean: 1.5, sd: null, min: 1.5, max: 1.5 })
    expect(summarize([])).toEqual({ n: 0, mean: null, sd: null, min: null, max: null })
  })

  it('summarizes each interval, excluding reports that went through the outbox', () => {
    const trials = buildReportTrials(rows)
    const { rows: summary, excludedQueued } = summaryRows(trials, buildAlertRows(rows))
    expect(excludedQueued).toBe(1)
    const sendToStored = summary.find((r) => r.interval === 'sendToStored' && r.network === 'all')!
    expect(sendToStored.n).toBe(2) // A and B; the queued report C (70 s) is excluded
    expect(sendToStored.mean).toBeCloseTo(0.9, 10)
    expect(sendToStored.sd).toBeCloseTo(Math.sqrt(0.02), 10) // values 0.8 and 1.0
    expect([sendToStored.min, sendToStored.max]).toEqual([0.8, 1])
    expect(summary.find((r) => r.interval === 'sendToDashboard' && r.network === 'wifi')).toMatchObject({ n: 2, mean: 2.5 })
    expect(summary.find((r) => r.interval === 'createdToPush' && r.network === 'all')).toMatchObject({ n: 1, mean: 0.4 })
    expect(summary.find((r) => r.interval === 'createdToShown' && r.network === 'cellular')).toMatchObject({ n: 1, mean: 2.5 })
  })
})

describe('report type filter', () => {
  it('keeps the trials of one type, and every trial under all', () => {
    const trials = buildReportTrials(rows)
    expect(trials.map((t) => t.reportType)).toEqual(['emergency', 'community_issue', null, null, null])
    expect(filterTrialsByType(trials, 'emergency').map((t) => t.reportId)).toEqual(['rep-a'])
    expect(filterTrialsByType(trials, 'community_issue').map((t) => t.reportId)).toEqual(['rep-b'])
    expect(filterTrialsByType(trials, 'all')).toHaveLength(5)
    const emergency = summaryRows(filterTrialsByType(trials, 'emergency'), buildAlertRows(rows))
    expect(emergency.rows.find((r) => r.interval === 'sendToStored' && r.network === 'all')).toMatchObject({ n: 1, mean: 0.8 })
  })
})

describe('alert rows', () => {
  it('gives one row per alert and device, and one empty row for an alert nobody showed', () => {
    expect(buildAlertRows(rows).map((r) => [r.alertId, r.device, r.createdToPush, r.createdToShown])).toEqual([
      ['al-1', 'Phone A', 0.4, 1],
      ['al-1', 'Phone B', 0.4, 2.5],
      ['al-2', null, null, null],
    ])
  })
})

describe('CSV output', () => {
  it('starts with a byte order mark, uses CRLF, and quotes commas, quotes, and line breaks', () => {
    expect(toCsv(['a', 'b'], [['x, y', 'say "hi"'], ['line\nbreak', null]])).toBe(
      '﻿a,b\r\n"x, y","say ""hi"""\r\n"line\nbreak",\r\n',
    )
  })

  it('never lets text run as a formula, but keeps negative numbers', () => {
    expect(toCsv(['label', 'value', 'flag'], [['=HYPERLINK("x")', -1.25, true], ['@cmd', 0, false]])).toBe(
      '﻿label,value,flag\r\n"\'=HYPERLINK(""x"")",-1.25,TRUE\r\n\'@cmd,0,FALSE\r\n',
    )
  })

  it('exports each table with fixed column names, ISO times, and seconds', () => {
    const trials = buildReportTrials(rows)
    const lines = reportsCsv(trials).split('\r\n')
    expect(lines[0]).toBe(
      '﻿trial,report_id,report_type,device_label,network,result,error_type,queued_offline,delivered_later,send_tapped_at,report_sent_at,stored_at,shown_on_dashboard_at,critical_banner_at,critical_push_at,send_to_stored_s,stored_to_dashboard_s,send_to_dashboard_s,stored_to_critical_banner_s',
    )
    expect(lines[1]).toBe(
      '1,rep-a,emergency,Phone A,wifi,sent,,FALSE,FALSE,2026-12-10T02:00:00.000Z,2026-12-10T02:00:01.200Z,2026-12-10T02:00:00.800Z,2026-12-10T02:00:02.000Z,,,0.8,1.2,2,',
    )
    expect(transmissionCsv(transmissionByNetwork(trials)).split('\r\n')[1]).toBe('wifi,2,2,0,0,0,0,100')
    expect(alertsCsv(buildAlertRows(rows)).split('\r\n')[2]).toBe(
      'al-1,Phone B,cellular,2026-12-10T02:00:50.000Z,2026-12-10T02:00:50.400Z,2026-12-10T02:00:52.500Z,0.4,2.5',
    )
    const summary = summaryRows(trials, buildAlertRows(rows))
    const summaryLines = summaryCsv(summary.rows, summary.excludedQueued).split('\r\n')
    expect(summaryLines[0]).toBe('﻿report_type,interval,network,n,mean_s,sd_s,min_s,max_s,queued_trials_excluded')
    expect(summaryLines[1]).toBe('all,send_to_stored,all,2,0.9,0.141,0.8,1,1')
    // The page's Report Type filter is written on report intervals only; alert intervals are never filtered.
    const filtered = summaryCsv(summary.rows, summary.excludedQueued, 'emergency').split('\r\n')
    expect(filtered[1]).toMatch(/^emergency,send_to_stored,/)
    expect(filtered.find((line) => line.includes('alert_created_to_push_sent'))).toMatch(/^all,/)
  })

  it('exports the GPS test reports with empty reference columns', () => {
    const csv = gpsCsv([
      { report_id: 'rep-a', report_type: 'community_issue', created_at: '2026-12-10T02:00:00.800Z', device_label: 'Phone A', network: 'wifi', lat: 13.91234, lng: 121.05123, gps_accuracy_m: 6.5, location_source: 'gps', barangay_name: 'Dita' },
    ])
    expect(csv.split('\r\n').slice(0, 2)).toEqual([
      '﻿report_id,report_type,created_at,device_label,network,lat,lng,gps_accuracy_m,location_source,barangay,reference_lat,reference_lng',
      'rep-a,community_issue,2026-12-10T02:00:00.800Z,Phone A,wifi,13.91234,121.05123,6.5,gps,Dita,,',
    ])
    expect(csvFileName('gps-reports', new Date(2026, 11, 9))).toBe('cuencaconnect-timing-gps-reports-2026-12-09.csv')
  })
})
