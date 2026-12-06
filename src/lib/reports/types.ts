/**
 * Two report types (Emergency Report and Community Issue Report). Every
 * category belongs to exactly one type, as in public.categories; a report
 * has categories of its own type only.
 */
export const REPORT_TYPES = ['emergency', 'community_issue'] as const
export type ReportType = (typeof REPORT_TYPES)[number]

export const EMERGENCY_CATEGORIES = ['fire', 'flood', 'medical', 'accident', 'crime', 'other_emergency'] as const
export const COMMUNITY_ISSUE_CATEGORIES = ['road', 'utilities', 'waste', 'health_sanitation', 'other_issue'] as const

export const REPORT_CATEGORIES = [...EMERGENCY_CATEGORIES, ...COMMUNITY_ISSUE_CATEGORIES] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

/** A report has one to three categories; the first is the main one (map pin). */
export const MAX_CATEGORIES = 3

/**
 * Overall status, derived in the database from the admin's review and each
 * office's route (never set by hand). 'acknowledged' appears only in older
 * timelines: an office receiving a report now makes it 'in_progress'.
 */
export type ReportStatus =
  | 'submitted'
  | 'accepted'
  | 'routed'
  | 'acknowledged'
  | 'in_progress'
  | 'resolved'
  | 'rejected'
  | 'duplicate'

/** Every status, in display order (labels: status.* translation keys). */
export const REPORT_STATUSES: ReportStatus[] = [
  'submitted',
  'accepted',
  'routed',
  'in_progress',
  'resolved',
  'rejected',
  'duplicate',
]

/** The normal path of a report, in order. */
export const STATUS_FLOW: ReportStatus[] = ['submitted', 'accepted', 'routed', 'in_progress', 'resolved']

/** One office's work on a report. */
export type RouteStatus = 'new' | 'acknowledged' | 'in_progress' | 'resolved' | 'returned'
export const ROUTE_STATUSES: RouteStatus[] = ['new', 'acknowledged', 'in_progress', 'resolved', 'returned']

/** What the reporter sees of each office (never remarks or return reasons). */
export interface OfficeProgress {
  name: string
  status: RouteStatus
}

export type VoteType = 'confirm' | 'dispute'

/** Outcome of Confirm/Dispute votes against the thresholds in the database. */
export type CommunityStatus = 'pending' | 'confirmed' | 'disputed'
export type LocationSource = 'gps' | 'adjusted' | 'manual'

export interface StatusEvent {
  status: ReportStatus
  note: string | null
  created_at: string
}

export interface MyReport {
  id: string
  report_type: ReportType
  categories: ReportCategory[]
  description: string
  status: ReportStatus
  created_at: string
  updated_at: string
  confirm_count: number
  dispute_count: number
}

export interface ReportDetail extends MyReport {
  lat: number
  lng: number
  location_source: LocationSource
  events: StatusEvent[]
  photoUrls: string[]
  /** Signed URL of the report's video, if it has one. */
  videoUrl: string | null
  /** Offices working on the report, with their status. */
  offices: OfficeProgress[]
  /** The admin's reason, for rejected or duplicate reports. */
  review_reason: string | null
  /** Triage marked the report critical (shows the "call a hotline" advice). */
  is_critical: boolean
}

/**
 * One row of nearby_reports() ("Reports in my barangays"). Never includes
 * the reporter, the description, or media.
 */
export interface MapReport {
  kind: 'report'
  /** Kept so residents can confirm or dispute. */
  id: string
  categories: ReportCategory[]
  status: ReportStatus
  /** Medical or crime: shown at the barangay reference point, date only. */
  is_sensitive: boolean
  is_critical: boolean
  community_status: CommunityStatus
  barangay_id: number
  barangay_name: string
  /** Exact pin for non-sensitive reports; the barangay reference point (or null) for sensitive ones. */
  lat: number | null
  lng: number | null
  /** yyyy-mm-dd, Philippine time. */
  reported_date: string
  /** 0 to 23 for non-sensitive reports; null for sensitive ones. */
  reported_hour: number | null
  confirm_count: number
  dispute_count: number
  my_vote: VoteType | null
  is_mine: boolean
}

/** Fewer than 3 sensitive reports in a barangay: only their number is shown. */
export interface SensitiveCount {
  kind: 'sensitive_count'
  barangay_id: number
  barangay_name: string
  lat: number | null
  lng: number | null
  sensitive_count: number
}

export type NearbyReport = MapReport | SensitiveCount

export interface VoteResult {
  confirm_count: number
  dispute_count: number
  my_vote: VoteType | null
}

/** A video checked on the device (format, size, and duration from its metadata). */
export interface VideoAttachment {
  blob: Blob
  mimeType: 'video/mp4' | 'video/quicktime' | 'video/webm'
  sizeBytes: number
  /** Rounded up to 0.1 s, as stored in report_media.duration_seconds. */
  durationSeconds: number
}

/** A report kept on the device until it is sent (offline outbox). */
export interface ReportDraft {
  clientUuid: string
  userId: string
  /** Emergency or Community Issue (drafts saved before the split lack it). */
  reportType?: ReportType
  /** One to three categories of the report's type, main category first. */
  categories: ReportCategory[]
  description: string
  lat: number
  lng: number
  accuracy: number | null
  locationSource: LocationSource
  /** Barangay where the incident happened (older drafts may lack it). */
  barangayId?: number | null
  photos: Blob[]
  /** At most one video (drafts saved before Batch 3 have none). */
  video?: VideoAttachment | null
  createdAt: string
  attempts: number
  lastError: string | null
  /**
   * The "similar report may already exist" warning was on screen when the
   * resident sent it (stored for the evaluation; older drafts lack it).
   */
  similarWarningShown?: boolean
}

/**
 * One row of similar_reports(): an open report that may describe the same
 * incident. Medical and crime reports (is_sensitive) carry only the main
 * category and the barangay, never a distance, status, or time.
 */
export interface SimilarReport {
  id: string
  main_category: ReportCategory
  status: ReportStatus | null
  community_status: CommunityStatus | null
  /** Rounded to 10 m; null for sensitive reports. */
  distance_m: number | null
  created_at: string | null
  /** Sensitive reports only. */
  barangay_name: string | null
  is_sensitive: boolean
  /** The report is in the resident's own or followed barangays (the vote rule). */
  can_confirm: boolean
  my_vote: VoteType | null
}
