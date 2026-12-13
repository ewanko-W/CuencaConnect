import { Upload, type UploadOptions } from 'tus-js-client'

/** Supabase's resumable (TUS) endpoint requires 6 MB chunks. */
export const TUS_CHUNK_SIZE = 6 * 1024 * 1024
import { VIDEO_BUCKET } from './buckets'

export { VIDEO_BUCKET }

export interface VideoUploadParams {
  supabaseUrl: string
  anonKey: string
  accessToken: string
  objectName: string
  file: Blob
  contentType: string
  onProgress?: (fraction: number) => void
}

type UploadLike = Pick<Upload, 'start' | 'findPreviousUploads' | 'resumeFromPreviousUpload'>
export type UploadFactory = (file: Blob, options: UploadOptions) => UploadLike

const defaultFactory: UploadFactory = (file, options) => new Upload(file, options)

/** The upload failed because the connection dropped: keep the draft and retry later. */
export class VideoUploadNetworkError extends Error {}

/**
 * Uploads a video with the TUS resumable protocol, as Supabase recommends for
 * files over 6 MB: a weak mobile connection resumes where it stopped instead
 * of starting over, also after the app is closed (progress is remembered in
 * this browser per object name). An object that already exists counts as
 * uploaded, so retrying a draft is safe.
 */
export function uploadVideo(params: VideoUploadParams, factory: UploadFactory = defaultFactory): Promise<void> {
  const { supabaseUrl, anonKey, accessToken, objectName, file, contentType, onProgress } = params
  return new Promise((resolve, reject) => {
    const upload = factory(file, {
      endpoint: `${supabaseUrl.replace(/\/$/, '')}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${accessToken}`, apikey: anonKey, 'x-upsert': 'false' },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: TUS_CHUNK_SIZE,
      metadata: { bucketName: VIDEO_BUCKET, objectName, contentType, cacheControl: '3600' },
      fingerprint: async () => `cuencaconnect-video:${objectName}`,
      onProgress: (sent, total) => onProgress?.(total > 0 ? sent / total : 0),
      onSuccess: () => {
        onProgress?.(1)
        resolve()
      },
      onError: (error) => {
        const status = (error as { originalResponse?: { getStatus(): number } | null }).originalResponse?.getStatus()
        if (status === 409) {
          // Already uploaded by an earlier attempt.
          onProgress?.(1)
          resolve()
        } else if (status === undefined || status === 0) {
          reject(new VideoUploadNetworkError(`Network error while uploading the video: ${error.message}`))
        } else {
          reject(new Error(error.message))
        }
      },
    })
    void upload
      .findPreviousUploads()
      .then((previous) => {
        if (previous.length > 0) upload.resumeFromPreviousUpload(previous[0])
        upload.start()
      })
      .catch(() => upload.start())
  })
}
