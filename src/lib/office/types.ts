import type { RouteHistoryEntry } from '../admin/types'
import type {
  CommunityStatus,
  ReportCategory,
  ReportStatus,
  RouteStatus,
  StatusEvent,
} from '../reports/types'

/** One row of office_reports(): a report routed to the signed-in office. */
export interface OfficeReportRow {
  id: string
  categories: ReportCategory[]
  description: string
  overall_status: ReportStatus
  route_status: RouteStatus
  is_critical: boolean
  severity: 'low' | 'medium' | 'high' | 'critical' | null
  barangay_name: string | null
  created_at: string
  routed_at: string
  route_updated_at: string
  confirm_count: number
  dispute_count: number
}

export type OfficeCounts = Record<RouteStatus, number>

export interface OfficeFilters {
  status: RouteStatus | ''
  category: ReportCategory | ''
  /** yyyy-mm-dd, Philippine time. */
  from: string
  to: string
}

export const DEFAULT_OFFICE_FILTERS: OfficeFilters = { status: '', category: '', from: '', to: '' }

/** Another office on the same report: name and status only (never remarks). */
export interface OfficeOnReport {
  office_id: number
  status: RouteStatus
  removed_at: string | null
  office: { name: string; code: string }
}

/** The signed-in office's own route (my_route_detail). */
export interface MyRoute {
  office_id: number
  status: RouteStatus
  return_reason: string | null
  routed_at: string
  updated_at: string
}

export interface OfficeReportDetail {
  id: string
  categories: ReportCategory[]
  description: string
  status: ReportStatus
  is_critical: boolean
  created_at: string
  lat: number
  lng: number
  location_source: string
  confirm_count: number
  dispute_count: number
  community_status: CommunityStatus
  barangay: { name: string } | null
  routes: OfficeOnReport[]
  events: StatusEvent[]
  /** Only this office's own history rows (RLS). */
  history: RouteHistoryEntry[]
  myRoute: MyRoute | null
  photoUrls: string[]
  video: { url: string; durationSeconds: number | null } | null
}
