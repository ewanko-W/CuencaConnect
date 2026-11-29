import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { signMedia } from '../reports/api'
import type { ReportCategory, ReportStatus, StatusEvent } from '../reports/types'
import { supabase } from '../supabaseClient'
import { ACTIVE_STATUSES, filterConditions } from './filters'
import type {
  AdminAlert,
  AdminOffice,
  AdminReport,
  AdminReportDetail,
  AlertInput,
  AuditEntry,
  CommunityThresholds,
  Keyword,
  KeywordLang,
  OfficeRef,
  ReportFilters,
  RoutingEntry,
  Severity,
  TriagePreview,
} from './types'

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

const REPORT_COLUMNS = `id, categories, description, status, severity, is_critical, priority_score, created_at,
  lat, lng, confirm_count, dispute_count, community_status, matched_keywords, suggested_office_ids,
  barangay:barangays (id, name),
  assigned_office:offices!reports_assigned_office_id_fkey (id, name, code)`

type ReportRow = Omit<AdminReport, 'suggested_offices'>

/**
 * suggested_office_ids is an array (one office per category), which
 * PostgREST cannot join, so the offices are looked up in one extra query.
 */
async function withSuggestedOffices<T extends ReportRow>(rows: T[]): Promise<(T & Pick<AdminReport, 'suggested_offices'>)[]> {
  const ids = [...new Set(rows.flatMap((r) => r.suggested_office_ids ?? []))]
  const offices = ids.length
    ? (check(await client().from('offices').select('id, name, code').in('id', ids)) as OfficeRef[])
    : []
  const byId = new Map(offices.map((o) => [o.id, o]))
  return rows.map((r) => ({
    ...r,
    suggested_offices: (r.suggested_office_ids ?? []).flatMap((id) => {
      const office = byId.get(id)
      return office ? [office] : []
    }),
  }))
}

// ---------- Reports ----------

export async function fetchAdminReports(filters: ReportFilters): Promise<AdminReport[]> {
  let query = client().from('reports').select(REPORT_COLUMNS)
  for (const condition of filterConditions(filters)) {
    if (condition.op === 'in') query = query.in(condition.column, condition.value)
    else if (condition.op === 'contains') query = query.contains(condition.column, condition.value)
    else query = query.eq(condition.column, condition.value)
  }
  return withSuggestedOffices(
    check(
      await query.order('priority_score', { ascending: false }).order('created_at', { ascending: false }).limit(500),
    ) as unknown as ReportRow[],
  )
}

/** Open critical reports, ignoring every filter (CLAUDE.md: always visible to admins). */
export async function fetchOpenCriticalReports(): Promise<AdminReport[]> {
  return withSuggestedOffices(
    check(
      await client()
        .from('reports')
        .select(REPORT_COLUMNS)
        .eq('is_critical', true)
        .in('status', ACTIVE_STATUSES)
        .order('created_at', { ascending: true }),
    ) as unknown as ReportRow[],
  )
}

export async function fetchAdminReport(id: string): Promise<AdminReportDetail> {
  const sb = client()
  const row = check(
    await sb
      .from('reports')
      .select(
        `${REPORT_COLUMNS}, location_source, gps_accuracy_m, resolved_at,
         reporter:profiles!reports_reporter_id_fkey (display_name),
         report_status_history (status, note, created_at),
         report_media (storage_path, media_type, duration_seconds),
         routing_history (id, note, created_at,
           from_office:offices!routing_history_from_office_id_fkey (name),
           to_office:offices!routing_history_to_office_id_fkey (name))`,
      )
      .eq('id', id)
      .single(),
  ) as unknown as ReportRow &
    Pick<AdminReportDetail, 'location_source' | 'gps_accuracy_m' | 'resolved_at' | 'reporter'> & {
      report_status_history: StatusEvent[]
      report_media: { storage_path: string; media_type: 'photo' | 'video'; duration_seconds: number | null }[]
      routing_history: RoutingEntry[]
    }

  const { photoUrls, videoUrl } = await signMedia(sb, row.report_media)
  const videoRow = row.report_media.find((m) => m.media_type === 'video')

  const { report_status_history, report_media: _media, routing_history, ...rest } = row
  const [report] = await withSuggestedOffices([rest])
  return {
    ...report,
    events: [...report_status_history].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    routing: [...routing_history].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    photoUrls,
    video: videoUrl ? { url: videoUrl, durationSeconds: videoRow?.duration_seconds ?? null } : null,
  }
}

export async function routeReport(reportId: string, officeId: number, note: string): Promise<void> {
  check(await client().rpc('route_report', { p_report_id: reportId, p_office_id: officeId, p_note: note || null }))
}

export async function setReportStatus(reportId: string, status: ReportStatus, note: string): Promise<void> {
  check(await client().rpc('set_report_status', { p_report_id: reportId, p_status: status, p_note: note || null }))
}

export async function fetchActiveOffices(): Promise<AdminOffice[]> {
  return check(
    await client().from('offices').select('id, name, code, handles_categories').eq('is_active', true).order('name'),
  ) as AdminOffice[]
}

/** Calls onChange whenever any visible report changes (Realtime + RLS). */
export function subscribeToReports(onChange: () => void): () => void {
  if (!supabase) return () => {}
  const sb = supabase
  const channel = sb
    .channel('admin-reports')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, onChange)
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}

// ---------- Alerts ----------

export async function fetchAllAlerts(): Promise<AdminAlert[]> {
  return check(
    await client()
      .from('alerts')
      .select('id, title, body, level, scope, target_barangay_ids, starts_at, expires_at, is_active, created_at')
      .order('created_at', { ascending: false })
      .limit(100),
  ) as AdminAlert[]
}

export function alertRow(input: AlertInput, now: Date = new Date()) {
  return {
    title: input.title.trim(),
    body: input.body.trim(),
    level: input.level,
    scope: input.scope,
    target_barangay_ids: input.scope === 'barangay' ? input.targetBarangayIds : [],
    starts_at: now.toISOString(),
    expires_at: input.expiresInHours ? new Date(now.getTime() + input.expiresInHours * 3600_000).toISOString() : null,
  }
}

export async function broadcastAlert(input: AlertInput): Promise<void> {
  // created_by defaults to auth.uid(); the insert is audited by a trigger.
  check(await client().from('alerts').insert(alertRow(input)))
}

export async function setAlertActive(id: string, isActive: boolean): Promise<void> {
  check(await client().from('alerts').update({ is_active: isActive }).eq('id', id))
}

// ---------- Keywords ----------

export async function fetchKeywords(): Promise<Keyword[]> {
  return check(
    await client()
      .from('keywords')
      .select('id, term, lang, category, severity, is_active, updated_at')
      .order('lang')
      .order('term'),
  ) as Keyword[]
}

export async function addKeyword(input: {
  term: string
  lang: KeywordLang
  category: ReportCategory | null
  severity: Severity
}): Promise<void> {
  check(await client().from('keywords').insert(input))
}

export async function updateKeyword(
  id: number,
  patch: Partial<Pick<Keyword, 'category' | 'severity' | 'is_active'>>,
): Promise<void> {
  check(await client().from('keywords').update(patch).eq('id', id))
}

export async function deleteKeyword(id: number): Promise<void> {
  check(await client().from('keywords').delete().eq('id', id))
}

export async function previewTriage(text: string, categories: ReportCategory[]): Promise<TriagePreview> {
  const rows = check(await client().rpc('preview_triage', { p_text: text, p_categories: categories })) as TriagePreview[]
  return rows[0]
}

// ---------- Community verification thresholds ----------

export async function fetchThresholds(): Promise<CommunityThresholds> {
  return check(
    await client()
      .from('community_thresholds')
      .select('min_confirms, min_disputes, dominance_ratio, updated_at')
      .single(),
  ) as CommunityThresholds
}

/** Statuses of all reports are recomputed by the database; the change is audited. */
export async function updateThresholds(
  values: Pick<CommunityThresholds, 'min_confirms' | 'min_disputes' | 'dominance_ratio'>,
): Promise<void> {
  check(await client().from('community_thresholds').update(values).eq('id', true))
}

// ---------- Audit ----------

export async function fetchAuditEntries(action: string): Promise<AuditEntry[]> {
  let query = client()
    .from('audit_log_entries')
    .select('id, created_at, action, table_name, record_id, old_data, new_data, actor_name, actor_role')
  if (action) query = query.like('action', `${action}%`)
  return check(await query.order('created_at', { ascending: false }).limit(200)) as AuditEntry[]
}
