import type { AlertLevel } from '../alerts/types'
import type { CommunityStatus, ReportCategory, ReportStatus, ReportType, RouteStatus, StatusEvent } from '../reports/types'

export type Severity = 'low' | 'medium' | 'high' | 'critical'
/** "Priority" in the dashboard is the triage severity (labels: priority.* translation keys). */
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low']

export interface OfficeRef {
  id: number
  name: string
  code: string
}

export interface AdminReport {
  id: string
  /** Emergency (MDRRMO, BFP, PNP) or Community Issue (MHO, MEO, MENRO). */
  report_type: ReportType
  /** One to three categories of that type, main category first. */
  categories: ReportCategory[]
  description: string
  status: ReportStatus
  severity: Severity | null
  is_critical: boolean
  priority_score: number
  created_at: string
  lat: number
  lng: number
  confirm_count: number
  dispute_count: number
  community_status: CommunityStatus
  matched_keywords: string[]
  barangay: { id: number; name: string } | null
  /** Triage suggestion: one office per category (ids from the database). */
  suggested_office_ids: number[]
  /** The same offices, resolved for display. */
  suggested_offices: OfficeRef[]
  /** The admin's decision; the overall `status` is derived from it and the routes. */
  review_status: ReviewStatus
  /** Offices with a route that was not removed. */
  office_ids: number[]
  routes: RouteSummary[]
}

export type ReviewStatus = 'pending' | 'accepted' | 'rejected' | 'duplicate'

/** One office's route as listed in the Command Center (no reasons). */
export interface RouteSummary {
  office_id: number
  status: RouteStatus
  removed_at: string | null
  office: OfficeRef
}

/** One office's route with its reasons (admin_report_routes RPC). */
export interface AdminRoute {
  office_id: number
  office_name: string
  office_code: string
  status: RouteStatus
  return_reason: string | null
  routed_at: string
  updated_at: string
  removed_at: string | null
  removal_reason: string | null
}

export type RouteHistoryEvent =
  | 'accepted'
  | 'rejected'
  | 'duplicate'
  | 'reopened'
  | 'routed'
  | 'removed'
  | 'status_changed'
  | 'returned'
  | 'remark'
  /** An admin moved the report to the other type (from/to hold the types). */
  | 'reclassified'

export interface RouteHistoryEntry {
  id: number
  event: RouteHistoryEvent
  from_status: string | null
  to_status: string | null
  note: string | null
  created_at: string
  office: { name: string } | null
  actor: { display_name: string } | null
}

/** Offices still working on a report: not removed and not returned. */
export function workingRoutes(report: Pick<AdminReport, 'routes'>): RouteSummary[] {
  return report.routes.filter((r) => !r.removed_at && r.status !== 'returned')
}

export interface AdminReportDetail extends AdminReport {
  location_source: string
  gps_accuracy_m: number | null
  resolved_at: string | null
  /** From admin_report_reporter(): only administrators see who sent a report. */
  reporterName: string | null
  review_reason: string | null
  reviewed_at: string | null
  events: StatusEvent[]
  history: RouteHistoryEntry[]
  adminRoutes: AdminRoute[]
  photoUrls: string[]
  video: { url: string; durationSeconds: number | null } | null
}

export interface AdminOffice extends OfficeRef {
  /** An office receives reports of this type only (route_report enforces it). */
  handles_type: ReportType
  handles_categories: ReportCategory[]
}

export type StatusFilter = 'active' | 'all' | ReportStatus

export interface ReportFilters {
  /** Command Center tab: All, Emergencies, or Community Issues. */
  reportType: ReportType | ''
  category: ReportCategory | ''
  status: StatusFilter
  severity: Severity | ''
  barangayId: number | ''
  /** Reports with a (not removed) route to this office. */
  officeId: number | ''
}

export const DEFAULT_FILTERS: ReportFilters = { reportType: '', category: '', status: 'active', severity: '', barangayId: '', officeId: '' }

export interface AdminAlert {
  id: string
  title_en: string
  body_en: string
  title_fil: string | null
  body_fil: string | null
  level: AlertLevel
  scope: 'municipality' | 'barangay'
  target_barangay_ids: number[]
  starts_at: string
  expires_at: string | null
  is_active: boolean
  ended_at: string | null
  created_at: string
}

export interface AlertInput {
  /** Required. */
  titleEn: string
  bodyEn: string
  /** Optional; both or neither. */
  titleFil: string
  bodyFil: string
  level: AlertLevel
  scope: 'municipality' | 'barangay'
  targetBarangayIds: number[]
  expiresInHours: number | null
}

export type KeywordLang = 'en' | 'fil'

export interface Keyword {
  id: number
  term: string
  lang: KeywordLang
  category: ReportCategory | null
  severity: Severity
  is_active: boolean
  updated_at: string
}

export interface TriagePreview {
  severity: Severity
  is_critical: boolean
  matched_keywords: string[]
  suggested_office_names: string[]
}

export interface AuditEntry {
  id: number
  created_at: string
  action: string
  table_name: string | null
  record_id: string | null
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  actor_name: string | null
  actor_role: string | null
}

export interface CommunityThresholds {
  min_confirms: number
  min_disputes: number
  dominance_ratio: number
  /** Similar report warning and possible duplicates: radius in metres (50 to 1000). */
  similar_radius_m: number
  /** Similar report warning and possible duplicates: time window in hours (1 to 72). */
  similar_window_hours: number
  updated_at: string
}

/** One row of possible_duplicate_reports() (admins only). */
export interface PossibleDuplicate {
  id: string
  categories: ReportCategory[]
  description: string
  status: ReportStatus
  review_status: ReviewStatus
  community_status: CommunityStatus
  is_critical: boolean
  barangay_name: string | null
  distance_m: number
  created_at: string
}
