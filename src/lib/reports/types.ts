export const REPORT_CATEGORIES = [
  'fire',
  'flood',
  'medical',
  'crime',
  'road',
  'utilities',
  'waste',
  'other',
] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

export type ReportStatus =
  | 'submitted'
  | 'routed'
  | 'acknowledged'
  | 'in_progress'
  | 'resolved'
  | 'rejected'
  | 'duplicate'

/** Every status, in display order (labels: status.* translation keys). */
export const REPORT_STATUSES: ReportStatus[] = [
  'submitted',
  'routed',
  'acknowledged',
  'in_progress',
  'resolved',
  'rejected',
  'duplicate',
]

/** The normal path of a report, in order. */
export const STATUS_FLOW: ReportStatus[] = ['submitted', 'routed', 'acknowledged', 'in_progress', 'resolved']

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
  category: ReportCategory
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
}

export interface NearbyReport {
  id: string
  category: ReportCategory
  status: ReportStatus
  approx_lat: number
  approx_lng: number
  distance_m: number
  created_at: string
  confirm_count: number
  dispute_count: number
  my_vote: VoteType | null
  is_mine: boolean
  is_critical: boolean
  community_status: CommunityStatus
}

export interface VoteResult {
  confirm_count: number
  dispute_count: number
  my_vote: VoteType | null
}

/** A report kept on the device until it is sent (offline outbox). */
export interface ReportDraft {
  clientUuid: string
  userId: string
  category: ReportCategory
  description: string
  lat: number
  lng: number
  accuracy: number | null
  locationSource: LocationSource
  /** Barangay where the incident happened (older drafts may lack it). */
  barangayId?: number | null
  photos: Blob[]
  createdAt: string
  attempts: number
  lastError: string | null
}
