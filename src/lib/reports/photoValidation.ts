import i18n from '../../i18n'

/** Must match the report-media bucket and report_media table limits. */
export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024

/** Returns an error message, or null when the (already prepared) photo can be uploaded. */
export function validatePhoto(photo: Blob): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(photo.type)) {
    return i18n.t('resident.report.errors.photoFormat')
  }
  if (photo.size > MAX_PHOTO_BYTES) {
    return i18n.t('resident.report.errors.photoSize')
  }
  if (photo.size === 0) return i18n.t('resident.report.errors.photoEmpty')
  return null
}
