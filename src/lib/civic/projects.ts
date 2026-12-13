import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import { isWithinCuenca } from '../geo/cuenca'
import { supabase } from '../supabaseClient'
import { removeCivicImage } from './civicMedia'
import type {
  ProjectDetail,
  ProjectInput,
  ProjectPhoto,
  ProjectStatus,
  ProjectSummary,
  ProjectUpdate,
  ProjectUpdateInput,
} from './types'

export const MAX_PROJECT_PHOTOS = 10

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

/** Progress as a whole number from 0 to 100. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** Ratings open once work has started (the database enforces the same rule). */
export function canRate(status: ProjectStatus): boolean {
  return status !== 'planned'
}

export interface ProjectFilters {
  status: ProjectStatus | 'all'
  /** A barangay id, 'municipal' for municipality-wide projects, or 'all'. */
  barangay: number | 'municipal' | 'all'
  followingOnly: boolean
}

export const NO_PROJECT_FILTERS: ProjectFilters = { status: 'all', barangay: 'all', followingOnly: false }

export function filterProjects(items: ProjectSummary[], filters: ProjectFilters): ProjectSummary[] {
  return items.filter(
    (p) =>
      (filters.status === 'all' || p.status === filters.status) &&
      (filters.barangay === 'all' ||
        (filters.barangay === 'municipal' ? p.barangay_id === null : p.barangay_id === filters.barangay)) &&
      (!filters.followingOnly || p.is_following),
  )
}

const STATUS_ORDER: Record<ProjectStatus, number> = { delayed: 0, ongoing: 1, planned: 2, completed: 3 }

/** Delayed first (they need attention), then ongoing, planned, completed; then by name. */
export function sortProjects(items: ProjectSummary[]): ProjectSummary[] {
  return [...items].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name))
}

export function emptyProject(): ProjectInput {
  return {
    name: '',
    description: '',
    officeId: null,
    barangayId: null,
    lat: null,
    lng: null,
    budget: '',
    fundSource: '',
    contractor: '',
    startDate: '',
    targetEndDate: '',
    actualEndDate: '',
    status: 'planned',
    isPublished: false,
  }
}

export function projectInput(p: ProjectSummary): ProjectInput {
  return {
    name: p.name,
    description: p.description,
    officeId: p.office_id,
    barangayId: p.barangay_id,
    lat: p.lat,
    lng: p.lng,
    budget: p.budget === null ? '' : String(p.budget),
    fundSource: p.fund_source ?? '',
    contractor: p.contractor ?? '',
    startDate: p.start_date ?? '',
    targetEndDate: p.target_end_date ?? '',
    actualEndDate: p.actual_end_date ?? '',
    status: p.status,
    isPublished: p.is_published,
  }
}

const MONEY = /^\d{1,12}(\.\d{1,2})?$/
const optionalText = (value: string) => {
  const v = value.trim()
  return v === '' || (v.length >= 2 && v.length <= 150)
}

/** Returns a translated error, or null when the project can be saved. */
export function validateProject(input: ProjectInput): string | null {
  const name = input.name.trim()
  if (name.length < 3 || name.length > 150) return i18n.t('admin.projects.errors.name')
  const description = input.description.trim()
  if (description.length < 10 || description.length > 3000) return i18n.t('admin.projects.errors.description')
  if (input.officeId === null) return i18n.t('admin.projects.errors.office')
  if (input.lat === null || input.lng === null) return i18n.t('admin.projects.errors.location')
  if (!isWithinCuenca({ lat: input.lat, lng: input.lng })) return i18n.t('admin.projects.errors.outsideCuenca')
  if (input.budget.trim() && !MONEY.test(input.budget.trim().replace(/,/g, ''))) return i18n.t('admin.projects.errors.budget')
  if (!optionalText(input.fundSource) || !optionalText(input.contractor)) return i18n.t('admin.projects.errors.shortText')
  if (input.startDate && input.targetEndDate && input.targetEndDate < input.startDate)
    return i18n.t('admin.projects.errors.targetBeforeStart')
  if (input.startDate && input.actualEndDate && input.actualEndDate < input.startDate)
    return i18n.t('admin.projects.errors.endBeforeStart')
  return null
}

/** The row written to public.projects for a form. */
export function projectRow(input: ProjectInput) {
  const text = (value: string) => value.trim() || null
  return {
    name: input.name.trim(),
    description: input.description.trim(),
    office_id: input.officeId,
    barangay_id: input.barangayId,
    lat: input.lat,
    lng: input.lng,
    budget: input.budget.trim() ? Number(input.budget.trim().replace(/,/g, '')) : null,
    fund_source: text(input.fundSource),
    contractor: text(input.contractor),
    start_date: input.startDate || null,
    target_end_date: input.targetEndDate || null,
    actual_end_date: input.actualEndDate || null,
    status: input.status,
    is_published: input.isPublished,
  }
}

/** Returns a translated error, or null when the progress update can be saved. */
export function validateUpdate(input: ProjectUpdateInput): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.updateDate)) return i18n.t('admin.projects.errors.updateDate')
  const note = input.note.trim()
  if (note.length < 3 || note.length > 1000) return i18n.t('admin.projects.errors.updateNote')
  if (!/^\d{1,3}$/.test(input.percent.trim()) || Number(input.percent) > 100) return i18n.t('admin.projects.errors.percent')
  return null
}

/** Today's date in the Philippines, for the update form ("2026-12-05"). */
export function todayInManila(now: Date = new Date()): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

// ---------------------------------------------------------------------------
// Residents and admins (RLS decides what is visible)
// ---------------------------------------------------------------------------

const LIST_COLUMNS = `id, name, description, office_id, office_name, office_code, barangay_id, barangay_name, lat, lng,
  budget, fund_source, contractor, start_date, target_end_date, actual_end_date, status, percent_complete,
  is_published, updated_at, rating_average, rating_count, photo_count, cover_path, is_following`

export async function fetchProjects(): Promise<ProjectSummary[]> {
  const rows = check(await client().from('project_list').select(LIST_COLUMNS).limit(300)) as ProjectSummary[]
  return sortProjects(rows)
}

export async function fetchProject(id: string): Promise<ProjectDetail | null> {
  const db = client()
  const project = check(await db.from('project_list').select(LIST_COLUMNS).eq('id', id).maybeSingle()) as ProjectSummary | null
  if (!project) return null
  const [photos, updates] = await Promise.all([
    db.from('project_photos').select('id, storage_path, caption, sort_order').eq('project_id', id).order('sort_order').order('created_at'),
    db
      .from('project_updates')
      .select('id, update_date, note, percent_complete, photo_path')
      .eq('project_id', id)
      .order('update_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ])
  return { ...project, photos: check(photos) as ProjectPhoto[], updates: check(updates) as ProjectUpdate[] }
}

/** The signed-in resident's own rating of a project, or null. */
export async function fetchMyRating(projectId: string): Promise<number | null> {
  const row = check(
    await client().from('project_ratings').select('rating').eq('project_id', projectId).maybeSingle(),
  ) as { rating: number } | null
  return row?.rating ?? null
}

export async function rateProject(projectId: string, rating: number): Promise<void> {
  check(await client().rpc('rate_project', { p_project_id: projectId, p_rating: rating }))
}

export async function fetchRatingSummary(projectId: string): Promise<{ average: number | null; total: number }> {
  const rows = check(await client().rpc('project_rating_summary', { p_project_id: projectId })) as
    | { average: number | null; total: number }[]
    | null
  return rows?.[0] ?? { average: null, total: 0 }
}

export async function followProject(projectId: string): Promise<void> {
  check(await client().from('project_follows').insert({ project_id: projectId }))
}

export async function unfollowProject(projectId: string): Promise<void> {
  check(await client().from('project_follows').delete().eq('project_id', projectId))
}

// ---------------------------------------------------------------------------
// Admins
// ---------------------------------------------------------------------------

/** Creates or updates a project and returns its id. */
export async function saveProject(input: ProjectInput, id: string | null): Promise<string> {
  const row = projectRow(input)
  const db = client().from('projects')
  const saved = check(
    id ? await db.update(row).eq('id', id).select('id').single() : await db.insert(row).select('id').single(),
  ) as { id: string }
  return saved.id
}

/** Deletes a project and then its stored photos (rows go with the project). */
export async function deleteProject(project: ProjectDetail): Promise<void> {
  check(await client().from('projects').delete().eq('id', project.id))
  const paths = [
    ...project.photos.map((p) => p.storage_path),
    ...project.updates.flatMap((u) => (u.photo_path ? [u.photo_path] : [])),
  ]
  await Promise.all(paths.map(removeCivicImage))
}

export async function addProjectPhoto(projectId: string, storagePath: string, caption: string, sortOrder: number): Promise<void> {
  check(
    await client()
      .from('project_photos')
      .insert({ project_id: projectId, storage_path: storagePath, caption: caption.trim() || null, sort_order: sortOrder }),
  )
}

export async function removeProjectPhoto(photo: ProjectPhoto): Promise<void> {
  check(await client().from('project_photos').delete().eq('id', photo.id))
  await removeCivicImage(photo.storage_path)
}

export async function addProjectUpdate(projectId: string, input: ProjectUpdateInput): Promise<void> {
  check(
    await client().from('project_updates').insert({
      project_id: projectId,
      update_date: input.updateDate,
      note: input.note.trim(),
      percent_complete: Number(input.percent),
      photo_path: input.photoPath,
    }),
  )
}

export async function deleteProjectUpdate(update: ProjectUpdate): Promise<void> {
  check(await client().from('project_updates').delete().eq('id', update.id))
  if (update.photo_path) await removeCivicImage(update.photo_path)
}
