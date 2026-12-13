import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { signMedia } from '../reports/api'
import type { ReportCategory, ReportType, StatusEvent } from '../reports/types'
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
  PossibleDuplicate,
  ReportFilters,
  RouteHistoryEntry,
  AdminRoute,
  ReviewStatus,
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

const REPORT_COLUMNS = `id, report_type, categories, description, status, review_status, severity, is_critical, priority_score,
  created_at, lat, lng, confirm_count, dispute_count, community_status, matched_keywords, suggested_office_ids,
  office_ids,
  barangay:barangays (id, name),
  routes:report_routes (office_id, status, removed_at, office:offices (id, name, code))`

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
        `${REPORT_COLUMNS}, location_source, gps_accuracy_m, resolved_at, review_reason, reviewed_at,
         report_status_history (status, note, created_at),
         report_media (storage_path, media_type, duration_seconds),
         report_route_history (id, event, from_status, to_status, note, created_at,
           office:offices (name),
           actor:profiles (display_name))`,
      )
      .eq('id', id)
      .single(),
  ) as unknown as ReportRow &
    Pick<AdminReportDetail, 'location_source' | 'gps_accuracy_m' | 'resolved_at' | 'review_reason' | 'reviewed_at'> & {
      report_status_history: StatusEvent[]
      report_media: { storage_path: string; media_type: 'photo' | 'video'; duration_seconds: number | null }[]
      report_route_history: RouteHistoryEntry[]
    }

  const [{ photoUrls, videoUrl }, adminRoutes, reporterName] = await Promise.all([
    signMedia(sb, row.report_media),
    fetchAdminRoutes(id),
    fetchReporterName(id),
  ])
  const videoRow = row.report_media.find((m) => m.media_type === 'video')

  const { report_status_history, report_media: _media, report_route_history, ...rest } = row
  const [report] = await withSuggestedOffices([rest])
  return {
    ...report,
    events: [...report_status_history].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    history: [...report_route_history].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id),
    adminRoutes,
    reporterName,
    photoUrls,
    video: videoUrl ? { url: videoUrl, durationSeconds: videoRow?.duration_seconds ?? null } : null,
  }
}

/**
 * Who sent the report (admin_report_reporter; admins only). reports.reporter_id
 * is not selectable by any client, so this is the only way to the name.
 */
export async function fetchReporterName(reportId: string): Promise<string | null> {
  return (check(await client().rpc('admin_report_reporter', { p_report_id: reportId })) as string | null) ?? null
}

/** Every route of a report with its return and removal reasons (admins only). */
export async function fetchAdminRoutes(reportId: string): Promise<AdminRoute[]> {
  return check(await client().rpc('admin_report_routes', { p_report_id: reportId })) as AdminRoute[]
}

/**
 * Moves a report to the other type with new categories of that type
 * (reclassify_report: admins only, a reason, no office working on it).
 */
export async function reclassifyReport(
  reportId: string,
  newType: ReportType,
  categories: ReportCategory[],
  reason: string,
): Promise<void> {
  check(
    await client().rpc('reclassify_report', {
      p_report_id: reportId,
      p_new_type: newType,
      p_new_categories: categories,
      p_reason: reason,
    }),
  )
}

/** Sends a report to one or more offices; a pending report is accepted at the same time. */
export async function routeReport(reportId: string, officeIds: number[], note: string): Promise<void> {
  check(await client().rpc('route_report', { p_report_id: reportId, p_office_ids: officeIds, p_note: note || null }))
}

/** Removes an office that has not started working on the report (reason required). */
export async function removeRoute(reportId: string, officeId: number, reason: string): Promise<void> {
  check(await client().rpc('remove_report_route', { p_report_id: reportId, p_office_id: officeId, p_reason: reason }))
}

/** Accept, reject, mark as duplicate, or reopen ('pending'); see reviewActions.ts. */
export async function reviewReport(reportId: string, decision: ReviewStatus, reason: string): Promise<void> {
  check(await client().rpc('review_report', { p_report_id: reportId, p_decision: decision, p_reason: reason || null }))
}

export async function fetchActiveOffices(): Promise<AdminOffice[]> {
  return check(
    await client().from('offices').select('id, name, code, handles_type, handles_categories').eq('is_active', true).order('name'),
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
      .select(
        'id, title_en, body_en, title_fil, body_fil, level, scope, target_barangay_ids, starts_at, expires_at, is_active, ended_at, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(100),
  ) as AdminAlert[]
}

export function alertRow(input: AlertInput, now: Date = new Date()) {
  return {
    title_en: input.titleEn.trim(),
    body_en: input.bodyEn.trim(),
    // Filipino text is optional: both or neither (enforced by the table).
    title_fil: input.titleFil.trim() || null,
    body_fil: input.bodyFil.trim() || null,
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

export type PersonalDataKind = 'phone' | 'email' | 'address' | 'name'

/** Kinds of personal data found in the alert text (a warning, not a block). */
export async function checkAlertText(input: Pick<AlertInput, 'titleEn' | 'bodyEn' | 'titleFil' | 'bodyFil'>): Promise<PersonalDataKind[]> {
  return check(
    await client().rpc('alert_text_warnings', {
      p_title_en: input.titleEn,
      p_body_en: input.bodyEn,
      p_title_fil: input.titleFil || null,
      p_body_fil: input.bodyFil || null,
    }),
  ) as PersonalDataKind[]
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
      .select('min_confirms, min_disputes, dominance_ratio, similar_radius_m, similar_window_hours, updated_at')
      .single(),
  ) as CommunityThresholds
}

/** Statuses of all reports are recomputed by the database; the change is audited. */
export async function updateThresholds(
  values: Pick<
    CommunityThresholds,
    'min_confirms' | 'min_disputes' | 'dominance_ratio' | 'similar_radius_m' | 'similar_window_hours'
  >,
): Promise<void> {
  check(await client().from('community_thresholds').update(values).eq('id', true))
}

// ---------- Possible duplicates ----------

/**
 * Other reports with a shared category, within the similarity radius and
 * time window of this report, of any status (possible_duplicate_reports).
 */
export async function fetchPossibleDuplicates(reportId: string): Promise<PossibleDuplicate[]> {
  return check(await client().rpc('possible_duplicate_reports', { p_report_id: reportId })) as PossibleDuplicate[]
}

// ---------- Audit ----------

export async function fetchAuditEntries(action: string): Promise<AuditEntry[]> {
  let query = client()
    .from('audit_log_entries')
    .select('id, created_at, action, table_name, record_id, old_data, new_data, actor_name, actor_role')
  if (action) query = query.like('action', `${action}%`)
  return check(await query.order('created_at', { ascending: false }).limit(200)) as AuditEntry[]
}
