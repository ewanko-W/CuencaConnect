// Pure logic of the ID image Edge Functions (id-image-url and
// purge-id-images), kept free of Deno APIs so Vitest can test it
// (src/test/idImage.test.ts runs it under Node).

/** The private bucket of ID images (nobody reads it directly). */
export const ID_IMAGE_BUCKET = 'id-documents'

/** Signed URLs for admins last about a minute; the page reloads them on demand. */
export const ID_IMAGE_URL_SECONDS = 60

export type IdImageSide = 'front' | 'back'

export interface IdImageRequest {
  verification_id: string
  side: IdImageSide
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseIdImageRequest(body: unknown): IdImageRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const { verification_id: id, side } = body as Record<string, unknown>
  if (typeof id !== 'string' || !UUID.test(id)) return null
  if (side !== 'front' && side !== 'back') return null
  return { verification_id: id, side }
}

/** The admin page calls id-image-url from the browser. */
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Error codes the admin page translates (src/lib/verification/adminApi.ts). */
export type IdImageErrorCode = 'unauthorized' | 'forbidden' | 'not_found' | 'image_deleted' | 'bad_request' | 'unavailable'

export interface IdImageError {
  status: number
  body: { error: IdImageErrorCode; message: string }
}

/**
 * Maps the error of public.id_image_view (a Postgres SQLSTATE, or a
 * PostgREST code for a missing or expired token) to an HTTP response.
 */
export function idImageError(code: string | null | undefined): IdImageError {
  if (code === '42501') return { status: 403, body: { error: 'forbidden', message: 'Only admins can view ID images.' } }
  if (code === 'P0002') return { status: 404, body: { error: 'not_found', message: 'The image was not found.' } }
  if (code === '55000') return { status: 410, body: { error: 'image_deleted', message: 'Image deleted after review' } }
  if (code === '22023') return { status: 400, body: { error: 'bad_request', message: 'Choose the front or back image.' } }
  if (code?.startsWith('PGRST3')) return { status: 401, body: { error: 'unauthorized', message: 'Sign in again.' } }
  return { status: 500, body: { error: 'unavailable', message: 'The image could not be loaded.' } }
}

// ---------- purge-id-images ----------

/** One row of public.id_images_due_for_purge(). */
export interface PurgeRow {
  verification_id: string | null
  path: string
}

/** The files to delete, and the verifications to mark as purged afterwards. */
export function groupPurgeRows(rows: PurgeRow[] | null | undefined): { paths: string[]; verificationIds: string[] } {
  const paths = new Set<string>()
  const ids = new Set<string>()
  for (const row of rows ?? []) {
    if (typeof row.path === 'string' && row.path) paths.add(row.path)
    if (row.verification_id) ids.add(row.verification_id)
  }
  return { paths: [...paths], verificationIds: [...ids] }
}

/** The Storage API removes at most this many files per call. */
export const PURGE_BATCH = 100

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
