/** Batch 7: civic engagement (announcements and the Citizen's Charter). */

export const ANNOUNCEMENT_CATEGORIES = ['advisory', 'news', 'event', 'ordinance'] as const
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number]

export const ANNOUNCEMENT_STATUSES = ['draft', 'published', 'archived'] as const
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number]

/** A row of public.announcements as the client reads it. */
export interface Announcement {
  id: string
  title: string
  body: string
  category: AnnouncementCategory
  image_path: string | null
  event_date: string | null
  target_barangay_ids: number[]
  is_pinned: boolean
  status: AnnouncementStatus
  published_at: string | null
  created_at: string
  updated_at: string
}

/** The admin announcement form. */
export interface AnnouncementInput {
  title: string
  body: string
  category: AnnouncementCategory
  imagePath: string | null
  /** Value of an <input type="datetime-local">, or '' for none. */
  eventDate: string
  allBarangays: boolean
  targetBarangayIds: number[]
  isPinned: boolean
}

/** An office with its Citizen's Charter contact details. */
export interface CharterOffice {
  id: number
  code: string
  name: string
  hotline: string | null
  contact_info: string | null
  office_hours: string | null
  contact_numbers: string[]
}

/** A search result from search_services(). */
export interface ServiceSummary {
  id: string
  office_id: number
  office_code: string
  office_name: string
  name: string
  description: string
  fee_amount: number | null
  fee_note: string | null
  processing_time: string | null
}

export interface ServiceRequirement {
  requirement: string
  where_to_secure: string | null
}

export interface ServiceStep {
  client_step: string
  office_action: string | null
  step_fee: number | null
  duration: string | null
  responsible_unit: string | null
}

/** A service with its office, requirements, and steps. */
export interface ServiceDetail {
  id: string
  office_id: number
  name: string
  description: string
  who_may_avail: string | null
  fee_amount: number | null
  fee_note: string | null
  processing_time: string | null
  is_published: boolean
  sort_order: number
  office: CharterOffice
  requirements: ServiceRequirement[]
  steps: ServiceStep[]
}

/** The admin service form (numbers are kept as text while editing). */
export interface ServiceInput {
  id: string | null
  officeId: number
  name: string
  description: string
  whoMayAvail: string
  feeAmount: string
  feeNote: string
  processingTime: string
  isPublished: boolean
  sortOrder: string
  requirements: { requirement: string; whereToSecure: string }[]
  steps: { clientStep: string; officeAction: string; stepFee: string; duration: string; responsibleUnit: string }[]
}

// ---------------------------------------------------------------------------
// Batch 7b: Project Transparency Board
// ---------------------------------------------------------------------------

export const PROJECT_STATUSES = ['planned', 'ongoing', 'delayed', 'completed'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

/** A row of the project_list view (RLS decides which projects appear). */
export interface ProjectSummary {
  id: string
  name: string
  description: string
  office_id: number
  office_name: string
  office_code: string
  barangay_id: number | null
  barangay_name: string | null
  lat: number
  lng: number
  budget: number | null
  fund_source: string | null
  contractor: string | null
  start_date: string | null
  target_end_date: string | null
  actual_end_date: string | null
  status: ProjectStatus
  percent_complete: number
  is_published: boolean
  updated_at: string
  rating_average: number | null
  rating_count: number
  photo_count: number
  cover_path: string | null
  is_following: boolean
}

export interface ProjectPhoto {
  id: string
  storage_path: string
  caption: string | null
  sort_order: number
}

export interface ProjectUpdate {
  id: string
  update_date: string
  note: string
  percent_complete: number
  photo_path: string | null
}

export interface ProjectDetail extends ProjectSummary {
  photos: ProjectPhoto[]
  updates: ProjectUpdate[]
}

/** The admin project form (text inputs keep strings). */
export interface ProjectInput {
  name: string
  description: string
  officeId: number | null
  /** null: municipality-wide. */
  barangayId: number | null
  lat: number | null
  lng: number | null
  budget: string
  fundSource: string
  contractor: string
  startDate: string
  targetEndDate: string
  actualEndDate: string
  status: ProjectStatus
  isPublished: boolean
}

export interface ProjectUpdateInput {
  updateDate: string
  note: string
  percent: string
  photoPath: string | null
}

// ---------------------------------------------------------------------------
// Polls (Batch 7c)
// ---------------------------------------------------------------------------
export const POLL_PHASES = ['open', 'upcoming', 'closed'] as const
export type PollPhase = (typeof POLL_PHASES)[number]

/** A row of public.poll_list (RLS decides which polls are listed). */
export interface PollSummary {
  id: string
  question: string
  description: string | null
  target_barangay_ids: number[]
  opens_at: string
  closes_at: string
  is_published: boolean
  created_at: string
  updated_at: string
  phase: PollPhase
  option_count: number
  /** The signed-in resident's own choice, or null. */
  my_option_id: string | null
  /** Admins only (null for everyone else). */
  vote_count: number | null
}

export interface PollOption {
  id: string
  position: number
  label: string
}

export interface PollDetail extends PollSummary {
  options: PollOption[]
}

export interface PollResult {
  option_id: string
  position: number
  label: string
  votes: number
  total: number
}

/** Admins only; barangays with fewer than 3 votes are grouped (id and name null). */
export interface BarangayResult {
  barangay_id: number | null
  barangay_name: string | null
  option_id: string
  votes: number
}

export interface PollInput {
  question: string
  description: string
  allBarangays: boolean
  targetBarangayIds: number[]
  /** datetime-local values in Philippine time ("2026-12-15T08:00"). */
  opensAt: string
  closesAt: string
  isPublished: boolean
  options: string[]
}

// ---------------------------------------------------------------------------
// Suggestions and participation (Batch 7c)
// ---------------------------------------------------------------------------
export const SUGGESTION_CATEGORIES = [
  'infrastructure',
  'environment',
  'health_sanitation',
  'peace_order',
  'permits_business',
  'events_tourism',
  'app_feedback',
  'other',
] as const
export type SuggestionCategory = (typeof SUGGESTION_CATEGORIES)[number]

export const SUGGESTION_STATUSES = ['received', 'under_review', 'answered'] as const
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number]

export interface Suggestion {
  id: string
  category: SuggestionCategory
  message: string
  status: SuggestionStatus
  reply: string | null
  replied_at: string | null
  created_at: string
  /** Admin inbox only: the sender's barangay (never the name). */
  barangay?: { name: string } | null
}

export interface Participation {
  reports_sent: number
  confirmations_given: number
  polls_answered: number
  suggestions_sent: number
}
