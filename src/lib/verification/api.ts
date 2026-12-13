import type { SupabaseClient } from '@supabase/supabase-js'
import type { VerificationEvent } from '../../../supabase/functions/_shared/pushPayload'
import i18n from '../../i18n'
import { prepareImage } from '../reports/image'
import { validatePhoto } from '../reports/photoValidation'
import { supabase } from '../supabaseClient'

/** Private bucket of ID images: residents upload into their own folder; nobody reads it. */
export const ID_BUCKET = 'id-documents'

export interface IdType {
  id: number
  name: string
  is_active: boolean
  sort_order: number
}

/** The resident's latest request (public.my_verification). Never the ID number: there is none. */
export interface MyVerification {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  id_type_name: string
  rejection_reason: string | null
  submitted_at: string
  reviewed_at: string | null
}

export interface VerificationNotification {
  id: string
  verification_id: string
  event: VerificationEvent
  created_at: string
  read_at: string | null
}

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

/** Active ID types for residents (RLS); admins also get inactive ones. */
export async function fetchIdTypes(): Promise<IdType[]> {
  const { data, error } = await client()
    .from('accepted_id_types')
    .select('id, name, is_active, sort_order')
    .order('sort_order')
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as IdType[]
}

export async function fetchMyVerification(): Promise<MyVerification | null> {
  const { data, error } = await client().rpc('my_verification')
  if (error) throw new Error(error.message)
  return ((data ?? []) as MyVerification[])[0] ?? null
}

/**
 * Scales down and re-encodes an ID photo on the device, like report photos.
 * Re-encoding removes the EXIF metadata (including any GPS location).
 * Returns the prepared photo, or throws a translated message.
 */
export async function prepareIdPhoto(file: Blob): Promise<Blob> {
  const prepared = await prepareImage(file)
  const problem = validatePhoto(prepared)
  if (problem) throw new Error(problem)
  return prepared
}

function extension(photo: Blob): string {
  return photo.type === 'image/png' ? 'png' : photo.type === 'image/webp' ? 'webp' : 'jpg'
}

async function uploadIdPhoto(userId: string, side: 'front' | 'back', photo: Blob): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}-${side}.${extension(photo)}`
  const { error } = await client().storage.from(ID_BUCKET).upload(path, photo, {
    contentType: photo.type,
    upsert: false,
  })
  if (error) throw new Error(error.message)
  return path
}

/**
 * Uploads the prepared photos into the resident's own folder, then asks the
 * database to create the pending request (submit_verification checks the
 * files, the consent, and the status). Online only: nothing is kept on the
 * device. Photos left behind by a failed request are deleted after 24 hours.
 */
export async function submitVerification(input: {
  userId: string
  idTypeId: number
  front: Blob
  back: Blob | null
}): Promise<string> {
  const frontPath = await uploadIdPhoto(input.userId, 'front', input.front)
  const backPath = input.back ? await uploadIdPhoto(input.userId, 'back', input.back) : null
  const { data, error } = await client().rpc('submit_verification', {
    p_id_type_id: input.idTypeId,
    p_front_path: frontPath,
    p_back_path: backPath,
  })
  if (error) throw new Error(error.message)
  return data as string
}

/** The resident's unread decision notifications (RLS: own rows only). */
export async function fetchUnreadVerificationNotifications(): Promise<VerificationNotification[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('verification_notifications')
    .select('id, verification_id, event, created_at, read_at')
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw new Error(error.message)
  return (data ?? []) as VerificationNotification[]
}

export async function markVerificationNotificationsRead(): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.rpc('mark_verification_notifications_read')
  if (error) throw new Error(error.message)
}

/** Calls onChange when an admin decides on the resident's request. Returns the unsubscribe function. */
export function subscribeToMyVerificationUpdates(userId: string, onChange: () => void): () => void {
  const sb = supabase
  if (!sb) return () => {}
  const channel = sb
    .channel(`verification-notifications-${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'verification_notifications', filter: `user_id=eq.${userId}` },
      () => onChange(),
    )
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}
