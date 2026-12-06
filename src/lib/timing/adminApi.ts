import type { ReportType } from '../reports/types'
import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { TimingEventRow } from './analysis'

/** Admin access to the test timing log (RLS: admins only). */
function client() {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

export interface TimingSettings {
  timing_log_enabled: boolean
  updated_at: string
}

export interface GpsTestReport {
  report_id: string
  report_type: ReportType
  created_at: string
  device_label: string | null
  network: string | null
  lat: number
  lng: number
  gps_accuracy_m: number | null
  location_source: string
  barangay_name: string | null
}

const PAGE = 1000
const MAX_ROWS = 20000

export async function fetchTimingSettings(): Promise<TimingSettings> {
  return check(await client().from('app_settings').select('timing_log_enabled, updated_at').single())
}

export async function setTimingLogEnabled(enabled: boolean): Promise<void> {
  check(await client().from('app_settings').update({ timing_log_enabled: enabled }).eq('id', true).select('id').single())
}

/** Every logged event, oldest first (read in pages; the log holds at most 20,000 rows). */
export async function fetchTimingEvents(): Promise<TimingEventRow[]> {
  const rows: TimingEventRow[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const page = check(
      await client()
        .from('timing_events')
        .select(
          'id, subject_type, subject_id, client_ref, event, client_at, server_at, round_trip_ms, device_label, network, queued_offline, user_role, details, report_type',
        )
        .order('id')
        .range(from, from + PAGE - 1),
    ) as TimingEventRow[]
    rows.push(...page)
    if (page.length < PAGE) break
  }
  return rows
}

export async function clearTimingLog(): Promise<number> {
  return check(await client().rpc('clear_timing_log')) as number
}

export async function fetchGpsTestReports(): Promise<GpsTestReport[]> {
  return (check(await client().rpc('timing_gps_reports')) ?? []) as GpsTestReport[]
}
