import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { RouteHistoryEntry } from '../admin/types'
import { signMedia } from '../reports/api'
import { ROUTE_STATUSES, type RouteStatus, type StatusEvent } from '../reports/types'
import { supabase } from '../supabaseClient'
import type { MyRoute, OfficeCounts, OfficeFilters, OfficeReportDetail, OfficeReportRow } from './types'

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

/** Counts of this office's reports by its own status (office_status_counts). */
export async function fetchOfficeCounts(): Promise<OfficeCounts> {
  const rows = check(await client().rpc('office_status_counts')) as { route_status: RouteStatus; total: number }[]
  const counts = Object.fromEntries(ROUTE_STATUSES.map((s) => [s, 0])) as OfficeCounts
  for (const row of rows) counts[row.route_status] = row.total
  return counts
}

/** Reports routed to this office, newest first (office_reports; RLS applies). */
export async function fetchOfficeReports(filters: OfficeFilters): Promise<OfficeReportRow[]> {
  return check(
    await client().rpc('office_reports', {
      p_status: filters.status || null,
      p_category: filters.category || null,
      p_from: filters.from || null,
      p_to: filters.to || null,
    }),
  ) as OfficeReportRow[]
}

/** The office's view of one report. Other offices' remarks are never returned (RLS). */
export async function fetchOfficeReport(id: string): Promise<OfficeReportDetail> {
  const sb = client()
  const [row, route] = await Promise.all([
    sb
      .from('reports')
      .select(
        `id, categories, description, status, is_critical, created_at, lat, lng, location_source,
         confirm_count, dispute_count, community_status,
         barangay:barangays (name),
         routes:report_routes (office_id, status, removed_at, office:offices (name, code)),
         report_status_history (status, note, created_at),
         report_media (storage_path, media_type, duration_seconds),
         report_route_history (id, event, from_status, to_status, note, created_at,
           office:offices (name),
           actor:profiles (display_name))`,
      )
      .eq('id', id)
      .single(),
    sb.rpc('my_route_detail', { p_report_id: id }),
  ])
  const data = check(row) as unknown as Omit<OfficeReportDetail, 'events' | 'history' | 'myRoute' | 'photoUrls' | 'video'> & {
    report_status_history: StatusEvent[]
    report_media: { storage_path: string; media_type: 'photo' | 'video'; duration_seconds: number | null }[]
    report_route_history: RouteHistoryEntry[]
  }
  const myRoute = ((check(route) as MyRoute[]) ?? [])[0] ?? null
  const { photoUrls, videoUrl } = await signMedia(sb, data.report_media)
  const videoRow = data.report_media.find((m) => m.media_type === 'video')
  const { report_status_history, report_media: _media, report_route_history, ...report } = data
  return {
    ...report,
    routes: report.routes.filter((r) => !r.removed_at),
    events: [...report_status_history].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    history: [...report_route_history].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id),
    myRoute,
    photoUrls,
    video: videoUrl ? { url: videoUrl, durationSeconds: videoRow?.duration_seconds ?? null } : null,
  }
}

export async function setRouteStatus(reportId: string, status: RouteStatus, remark: string): Promise<void> {
  check(await client().rpc('set_route_status', { p_report_id: reportId, p_status: status, p_remark: remark || null }))
}

export async function returnReport(reportId: string, reason: string): Promise<void> {
  check(await client().rpc('return_report', { p_report_id: reportId, p_reason: reason }))
}

export async function addRemark(reportId: string, remark: string): Promise<void> {
  check(await client().rpc('add_route_remark', { p_report_id: reportId, p_remark: remark }))
}

/** Calls onChange whenever a route visible to this office changes (Realtime + RLS). */
export function subscribeToRoutes(onChange: () => void): () => void {
  if (!supabase) return () => {}
  const sb = supabase
  const channel = sb
    .channel('office-routes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'report_routes' }, onChange)
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}
