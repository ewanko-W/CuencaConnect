import { describe, expect, it } from 'vitest'
import {
  chunk,
  CORS_HEADERS,
  groupPurgeRows,
  ID_IMAGE_BUCKET,
  ID_IMAGE_URL_SECONDS,
  idImageError,
  parseIdImageRequest,
} from '../../supabase/functions/_shared/idImage'

// Logic of the id-image-url and purge-id-images Edge Functions
// (supabase/functions), tested here because this environment has no Deno.
const ID = '7d7f6a8e-9a4b-4c8d-8e2f-0a1b2c3d4e5f'

describe('id-image-url', () => {
  it('accepts only a verification id and a side', () => {
    expect(parseIdImageRequest({ verification_id: ID, side: 'front' })).toEqual({ verification_id: ID, side: 'front' })
    expect(parseIdImageRequest({ verification_id: ID, side: 'back' })).toEqual({ verification_id: ID, side: 'back' })
    expect(parseIdImageRequest({ verification_id: ID, side: 'selfie' })).toBeNull()
    expect(parseIdImageRequest({ verification_id: 'abc', side: 'front' })).toBeNull()
    expect(parseIdImageRequest(null)).toBeNull()
    expect(parseIdImageRequest('front')).toBeNull()
  })

  it('signs URLs for about a minute, from the private bucket', () => {
    expect(ID_IMAGE_URL_SECONDS).toBe(60)
    expect(ID_IMAGE_BUCKET).toBe('id-documents')
    expect(CORS_HEADERS['Access-Control-Allow-Headers']).toContain('authorization')
  })

  it('maps database errors to clear responses', () => {
    expect(idImageError('55000')).toEqual({
      status: 410,
      body: { error: 'image_deleted', message: 'Image deleted after review' },
    })
    expect(idImageError('42501').status).toBe(403)
    expect(idImageError('P0002').status).toBe(404)
    expect(idImageError('22023').status).toBe(400)
    expect(idImageError('PGRST301').status).toBe(401)
    expect(idImageError(undefined)).toMatchObject({ status: 500, body: { error: 'unavailable' } })
  })
})

describe('purge-id-images', () => {
  it('lists each file once and marks only verifications, not orphan uploads', () => {
    expect(
      groupPurgeRows([
        { verification_id: 'v1', path: 'u1/front.jpg' },
        { verification_id: 'v1', path: 'u1/back.jpg' },
        { verification_id: null, path: 'u2/orphan.jpg' },
        { verification_id: 'v1', path: 'u1/front.jpg' },
      ]),
    ).toEqual({ paths: ['u1/front.jpg', 'u1/back.jpg', 'u2/orphan.jpg'], verificationIds: ['v1'] })
    expect(groupPurgeRows(null)).toEqual({ paths: [], verificationIds: [] })
  })

  it('deletes in batches', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 100)).toEqual([])
  })
})
