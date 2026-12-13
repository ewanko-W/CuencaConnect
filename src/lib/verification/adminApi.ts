import type { SupabaseClient } from '@supabase/supabase-js'
import type { IdImageErrorCode, IdImageSide } from '../../../supabase/functions/_shared/idImage'
import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { IdType } from './api'

/** One row of public.pending_verifications() (admins only; no paths, no ID number). */
export interface PendingVerification {
  id: string
  display_name: string
  barangay_name: string | null
  id_type_name: string
  has_back: boolean
  submitted_at: string
}

/** public.verification_detail(): what the review page shows. */
export interface VerificationDetail {
  id: string
  display_name: string
  barangay_name: string | null
  id_type_name: string
  status: 'pending' | 'approved' | 'rejected'
  has_back: boolean
  rejection_reason: string | null
  submitted_at: string
  reviewed_at: string | null
  reviewer_name: string | null
  images_purged_at: string | null
}

export type VerificationDecision = 'approve' | 'reject'

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

export async function fetchPendingVerifications(): Promise<PendingVerification[]> {
  const { data, error } = await client().rpc('pending_verifications')
  if (error) throw new Error(error.message)
  return (data ?? []) as PendingVerification[]
}

export async function fetchVerificationDetail(id: string): Promise<VerificationDetail | null> {
  const { data, error } = await client().rpc('verification_detail', { p_verification_id: id })
  if (error) throw new Error(error.message)
  return ((data ?? []) as VerificationDetail[])[0] ?? null
}

/** The number for the sidebar badge. Returns 0 when it cannot be read. */
export async function fetchPendingVerificationCount(): Promise<number> {
  if (!supabase) return 0
  const { data, error } = await supabase.rpc('pending_verification_count')
  if (error) return 0
  return Number(data ?? 0)
}

/** Decided verifications whose images are more than a day past the 7-day purge. */
export async function fetchPurgeOverdue(): Promise<number> {
  const { data, error } = await client().rpc('id_image_purge_overdue')
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function reviewVerification(id: string, decision: VerificationDecision, reason: string | null): Promise<void> {
  const { error } = await client().rpc('review_verification', {
    p_verification_id: id,
    p_decision: decision,
    p_reason: reason,
  })
  if (error) throw new Error(error.message)
}

/** Refused by id-image-url: the code lets the page show "Image deleted after review". */
export class IdImageError extends Error {
  readonly code: IdImageErrorCode
  constructor(code: IdImageErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const ERROR_CODES: IdImageErrorCode[] = ['unauthorized', 'forbidden', 'not_found', 'image_deleted', 'bad_request', 'unavailable']

/**
 * Asks the id-image-url Edge Function for a signed URL of one side of the
 * ID. The function checks that the caller is an admin, writes one audit_log
 * row per view, and returns a link that expires after about 60 seconds.
 */
export async function fetchIdImageUrl(verificationId: string, side: IdImageSide): Promise<{ url: string; expiresIn: number }> {
  const { data, error } = await client().functions.invoke('id-image-url', {
    body: { verification_id: verificationId, side },
  })
  if (error) {
    const context = (error as { context?: unknown }).context
    let body: { error?: string; message?: string } | null = null
    if (context instanceof Response) body = await context.json().catch(() => null)
    const code = ERROR_CODES.find((c) => c === body?.error) ?? 'unavailable'
    throw new IdImageError(code, body?.message ?? error.message)
  }
  const result = data as { url?: string; expires_in?: number } | null
  if (!result?.url) throw new IdImageError('unavailable', 'No URL returned')
  return { url: result.url, expiresIn: result.expires_in ?? 60 }
}

let channelCount = 0

/**
 * Calls onChange when any verification is submitted or reviewed (admins
 * read every row). The sidebar badge and the list page subscribe at the
 * same time, so each subscription gets its own channel name: supabase-js
 * reuses a channel with the same name and refuses new callbacks on it.
 */
export function subscribeToVerificationChanges(onChange: () => void): () => void {
  const sb = supabase
  if (!sb) return () => {}
  channelCount += 1
  const channel = sb
    .channel(`admin-id-verifications-${channelCount}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'id_verifications' }, () => onChange())
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}

// ---------- accepted_id_types (admins: full CRUD through RLS; audited) ----------

/** The name rule of accepted_id_types (2 to 80 characters). */
export function validateIdTypeName(name: string): 'nameRequired' | 'nameLength' | null {
  const trimmed = name.trim()
  if (!trimmed) return 'nameRequired'
  if (trimmed.length < 2 || trimmed.length > 80) return 'nameLength'
  return null
}

export async function createIdType(input: { name: string; sort_order: number }): Promise<void> {
  const { error } = await client().from('accepted_id_types').insert({ name: input.name.trim(), sort_order: input.sort_order })
  if (error) throw new Error(error.message)
}

export async function updateIdType(id: number, patch: Partial<Pick<IdType, 'name' | 'sort_order' | 'is_active'>>): Promise<void> {
  const row = patch.name === undefined ? patch : { ...patch, name: patch.name.trim() }
  const { error } = await client().from('accepted_id_types').update(row).eq('id', id)
  if (error) throw new Error(error.message)
}
