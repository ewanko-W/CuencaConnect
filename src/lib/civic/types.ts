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
