import i18n from '../../i18n'
import { prepareImage } from '../reports/image'
import { validatePhoto } from '../reports/photoValidation'
import { supabase } from '../supabaseClient'

/** Public bucket for photos of public information (admins upload). */
export const CIVIC_BUCKET = 'civic-media'
export type CivicFolder = 'announcements' | 'projects' | 'project-updates'

/** Public URL of a civic-media photo (empty when Supabase is not configured). */
export function civicImageUrl(path: string | null): string {
  if (!path || !supabase) return ''
  return supabase.storage.from(CIVIC_BUCKET).getPublicUrl(path).data.publicUrl
}

/**
 * Uploads a photo to civic-media and returns its path. The photo is scaled
 * down and re-encoded first, which also removes its EXIF metadata (such as
 * the GPS location the camera recorded).
 */
export async function uploadCivicImage(folder: CivicFolder, file: Blob): Promise<string> {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  const prepared = await prepareImage(file)
  const problem = validatePhoto(prepared)
  if (problem) throw new Error(problem)
  const ext = prepared.type === 'image/png' ? 'png' : prepared.type === 'image/webp' ? 'webp' : 'jpg'
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(CIVIC_BUCKET).upload(path, prepared, {
    contentType: prepared.type,
    upsert: false,
  })
  if (error) throw new Error(error.message)
  return path
}

/** Deletes a civic-media photo; failures are ignored (the row is what matters). */
export async function removeCivicImage(path: string): Promise<void> {
  if (!supabase) return
  await supabase.storage.from(CIVIC_BUCKET).remove([path])
}
