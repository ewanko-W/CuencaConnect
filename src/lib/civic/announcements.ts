import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { Announcement, AnnouncementCategory, AnnouncementInput, AnnouncementStatus } from './types'

const COLUMNS =
  'id, title, body, category, image_path, event_date, target_barangay_ids, is_pinned, status, published_at, created_at, updated_at'

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

// ---------------------------------------------------------------------------
// Pure helpers (tested without a database)
// ---------------------------------------------------------------------------

/** Pinned posts first, then the most recently published. */
export function sortFeed(items: Announcement[]): Announcement[] {
  const time = (a: Announcement) => new Date(a.published_at ?? a.created_at).getTime()
  return [...items].sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || time(b) - time(a))
}

/** Keeps the posts of one category ('all' keeps every post). */
export function filterByCategory(items: Announcement[], category: AnnouncementCategory | 'all'): Announcement[] {
  return category === 'all' ? items : items.filter((a) => a.category === category)
}

export const EMPTY_ANNOUNCEMENT: AnnouncementInput = {
  title: '',
  body: '',
  category: 'news',
  imagePath: null,
  eventDate: '',
  allBarangays: true,
  targetBarangayIds: [],
  isPinned: false,
}

/** Returns a translated error, or null when the form can be saved. */
export function validateAnnouncement(input: AnnouncementInput, status: AnnouncementStatus): string | null {
  const title = input.title.trim()
  if (title.length < 3 || title.length > 150) return i18n.t('admin.announcements.errors.title')
  const body = input.body.trim()
  if (body.length < 1 || body.length > 5000) return i18n.t('admin.announcements.errors.body')
  if (!input.allBarangays && input.targetBarangayIds.length === 0) return i18n.t('admin.announcements.errors.barangays')
  if (input.eventDate && Number.isNaN(fromLocalInput(input.eventDate).getTime())) return i18n.t('admin.announcements.errors.eventDate')
  if (input.isPinned && status !== 'published') return i18n.t('admin.announcements.errors.pinDraft')
  return null
}

/** The row written to public.announcements for a form. */
export function announcementRow(input: AnnouncementInput, status: AnnouncementStatus) {
  return {
    title: input.title.trim(),
    body: input.body.trim(),
    category: input.category,
    image_path: input.imagePath,
    event_date: input.eventDate ? fromLocalInput(input.eventDate).toISOString() : null,
    target_barangay_ids: input.allBarangays ? [] : [...input.targetBarangayIds].sort((a, b) => a - b),
    is_pinned: status === 'published' && input.isPinned,
    status,
  }
}

/** The form for an existing announcement. */
export function announcementInput(a: Announcement): AnnouncementInput {
  return {
    title: a.title,
    body: a.body,
    category: a.category,
    imagePath: a.image_path,
    eventDate: a.event_date ? toLocalInput(a.event_date) : '',
    allBarangays: a.target_barangay_ids.length === 0,
    targetBarangayIds: a.target_barangay_ids,
    isPinned: a.is_pinned,
  }
}

/** The value of a datetime-local input ("2026-12-15T08:00"), read as Philippine time. */
export function fromLocalInput(value: string): Date {
  return new Date(`${value}:00+08:00`)
}

/** ISO time to the value of a datetime-local input, in Philippine time. */
export function toLocalInput(iso: string): string {
  const manila = new Date(new Date(iso).getTime() + 8 * 60 * 60 * 1000)
  return manila.toISOString().slice(0, 16)
}

// ---------------------------------------------------------------------------
// Residents (RLS returns only the published posts for their barangay)
// ---------------------------------------------------------------------------

export async function fetchFeed(): Promise<Announcement[]> {
  const rows = check(
    await client()
      .from('announcements')
      .select(COLUMNS)
      .eq('status', 'published')
      .order('is_pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(100),
  ) as Announcement[]
  return sortFeed(rows)
}

export async function fetchAnnouncement(id: string): Promise<Announcement | null> {
  return check(await client().from('announcements').select(COLUMNS).eq('id', id).maybeSingle()) as Announcement | null
}

// ---------------------------------------------------------------------------
// Admins
// ---------------------------------------------------------------------------

export async function fetchAllAnnouncements(): Promise<Announcement[]> {
  return check(
    await client().from('announcements').select(COLUMNS).order('updated_at', { ascending: false }).limit(300),
  ) as Announcement[]
}

export async function saveAnnouncement(
  input: AnnouncementInput,
  status: AnnouncementStatus,
  id: string | null,
): Promise<void> {
  const row = announcementRow(input, status)
  const db = client().from('announcements')
  check(id ? await db.update(row).eq('id', id) : await db.insert(row))
}

export async function updateAnnouncement(
  id: string,
  changes: Partial<{ status: AnnouncementStatus; is_pinned: boolean }>,
): Promise<void> {
  check(await client().from('announcements').update(changes).eq('id', id))
}

export async function deleteAnnouncement(id: string): Promise<void> {
  check(await client().from('announcements').delete().eq('id', id))
}
