import type { UploadOptions } from 'tus-js-client'
import { describe, expect, it, vi } from 'vitest'
import { TUS_CHUNK_SIZE, uploadVideo, VideoUploadNetworkError, type UploadFactory } from './videoUpload'

const params = {
  supabaseUrl: 'https://demo.supabase.co/',
  anonKey: 'anon-key',
  accessToken: 'user-token',
  objectName: 'user-1/client-1/video.mp4',
  file: new Blob(['x'], { type: 'video/mp4' }),
  contentType: 'video/mp4',
}

/** A fake TUS upload that ends the way `finish` says. */
function fakeFactory(finish: (options: UploadOptions) => void, previous: unknown[] = []) {
  const calls: { options?: UploadOptions; resumed: unknown; started: boolean } = { resumed: null, started: false }
  const factory: UploadFactory = (_file, options) => {
    calls.options = options
    return {
      findPreviousUploads: async () => previous as never,
      resumeFromPreviousUpload: (p) => {
        calls.resumed = p
      },
      start: () => {
        calls.started = true
        finish(options)
      },
    }
  }
  return { factory, calls }
}

const httpError = (status: number) =>
  Object.assign(new Error(`status ${status}`), { originalResponse: { getStatus: () => status } })

describe('uploadVideo', () => {
  it('uses the Supabase resumable endpoint with 6 MB chunks and the user token', async () => {
    const onProgress = vi.fn()
    const { factory, calls } = fakeFactory((o) => {
      o.onProgress?.(3, 6)
      o.onSuccess?.({} as never)
    })
    await uploadVideo({ ...params, onProgress }, factory)
    expect(calls.options).toMatchObject({
      endpoint: 'https://demo.supabase.co/storage/v1/upload/resumable',
      chunkSize: TUS_CHUNK_SIZE,
      headers: { authorization: 'Bearer user-token', apikey: 'anon-key', 'x-upsert': 'false' },
      metadata: { bucketName: 'report-videos', objectName: 'user-1/client-1/video.mp4', contentType: 'video/mp4' },
    })
    expect(onProgress).toHaveBeenCalledWith(0.5)
    expect(onProgress).toHaveBeenLastCalledWith(1)
  })

  it('resumes an earlier, unfinished upload of the same video', async () => {
    const { factory, calls } = fakeFactory((o) => o.onSuccess?.({} as never), [{ uploadUrl: 'https://x/1' }])
    await uploadVideo(params, factory)
    expect(calls.resumed).toEqual({ uploadUrl: 'https://x/1' })
  })

  it('treats "already exists" (409) as uploaded, so a retry is safe', async () => {
    const { factory } = fakeFactory((o) => o.onError?.(httpError(409)))
    await expect(uploadVideo(params, factory)).resolves.toBeUndefined()
  })

  it('reports a dropped connection as a network error (the draft is kept)', async () => {
    const { factory } = fakeFactory((o) => o.onError?.(new Error('tus: failed to upload chunk')))
    await expect(uploadVideo(params, factory)).rejects.toBeInstanceOf(VideoUploadNetworkError)
  })

  it('reports a refusal by the server (e.g. 403) as a rule violation', async () => {
    const { factory } = fakeFactory((o) => o.onError?.(httpError(403)))
    const error = await uploadVideo(params, factory).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(VideoUploadNetworkError)
  })
})
