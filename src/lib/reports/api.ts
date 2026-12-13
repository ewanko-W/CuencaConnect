import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isRetryableError } from '../network'
import { readSupabaseConfig, supabase } from '../supabaseClient'
import { videoExtension } from './videoValidation'
import { MEDIA_BUCKET, VIDEO_BUCKET } from './buckets'
import { draftTypeAndCategories } from './reportTypes'
import type {
  MyReport,
  NearbyReport,
  ReportDetail,
  ReportDraft,
  StatusEvent,
  VoteResult,
  VoteType,
} from './types'

export { isRetryableError, VIDEO_BUCKET }

export { MEDIA_BUCKET }
const SIGNED_URL_SECONDS = 300

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function fail(message: string): never {
  throw new Error(message)
}

export interface SendOptions {
  /** Video upload progress from 0 to 1. */
  onVideoProgress?: (fraction: number) => void
}

/**
 * Sends a draft: creates the report with its categories (idempotent by
 * clientUuid), uploads each photo to "<clientUuid>/<n>.jpg" and the
 * video (resumable) to "<clientUuid>/video.<ext>", and records each
 * file in report_media. Safe to call again after a partial failure.
 */
export async function sendReport(draft: ReportDraft, options: SendOptions = {}): Promise<string> {
  const sb = client()
  const { reportType, categories } = draftTypeAndCategories(draft)
  const { data: reportId, error } = await sb.rpc('submit_report', {
    p_client_uuid: draft.clientUuid,
    p_report_type: reportType,
    p_categories: categories,
    p_description: draft.description,
    p_lat: draft.lat,
    p_lng: draft.lng,
    p_accuracy_m: draft.accuracy,
    p_location_source: draft.locationSource,
    p_barangay_id: draft.barangayId ?? null,
    p_similar_warning_shown: draft.similarWarningShown ?? false,
  })
  if (error) fail(error.message)

  // On a retry, skip photos that an earlier attempt already uploaded.
  // The folder is the report's random client_uuid: no user id in the path
  // or in signed URLs, so offices never learn who sent the report.
  const folder = draft.clientUuid
  const existing = draft.photos.length
    ? new Set(((await sb.storage.from(MEDIA_BUCKET).list(folder)).data ?? []).map((f) => f.name))
    : new Set<string>()

  for (const [index, photo] of draft.photos.entries()) {
    const fileName = `${index + 1}.jpg`
    const path = `${folder}/${fileName}`
    const upload = existing.has(fileName)
      ? { error: null }
      : await sb.storage
      .from(MEDIA_BUCKET)
      .upload(path, photo, { contentType: photo.type || 'image/jpeg', upsert: false })
    // A retry may find the file already uploaded; that is fine.
    if (upload.error && !/already exists|duplicate/i.test(upload.error.message)) fail(upload.error.message)

    const media = await sb.from('report_media').upsert(
      {
        report_id: reportId as string,
        storage_path: path,
        mime_type: photo.type || 'image/jpeg',
        size_bytes: photo.size,
      },
      { onConflict: 'storage_path', ignoreDuplicates: true },
    )
    if (media.error) fail(media.error.message)
  }

  if (draft.video) await sendVideo(sb, reportId as string, draft, options)
  return reportId as string
}

async function sendVideo(sb: SupabaseClient, reportId: string, draft: ReportDraft, options: SendOptions) {
  const video = draft.video!
  const config = readSupabaseConfig()
  const { data } = await sb.auth.getSession()
  if (!config || !data.session) fail(i18n.t('serverErrors.signInRequired'))
  const path = `${draft.clientUuid}/video.${videoExtension(video.mimeType)}`
  // Loaded only when a report has a video, keeping tus-js-client out of the first page load.
  const { uploadVideo } = await import('./videoUpload')
  await uploadVideo({
    supabaseUrl: config.url,
    anonKey: config.anonKey,
    accessToken: data.session.access_token,
    objectName: path,
    file: video.blob,
    contentType: video.mimeType,
    onProgress: options.onVideoProgress,
  })
  const media = await sb.from('report_media').upsert(
    {
      report_id: reportId,
      storage_path: path,
      mime_type: video.mimeType,
      size_bytes: video.sizeBytes,
      media_type: 'video',
      duration_seconds: video.durationSeconds,
    },
    { onConflict: 'storage_path', ignoreDuplicates: true },
  )
  if (media.error) fail(media.error.message)
}

/** The resident's own reports (my_reports RPC: no internal fields). */
export async function fetchMyReports(): Promise<MyReport[]> {
  const { data, error } = await client().rpc('my_reports')
  if (error) fail(error.message)
  return data as MyReport[]
}

type DetailRow = Omit<ReportDetail, 'events' | 'photoUrls' | 'videoUrl'> & {
  events: StatusEvent[]
  media: { storage_path: string; media_type: 'photo' | 'video' }[]
}

/** One of the resident's reports with its timeline, media, and offices (my_report_detail RPC). */
export async function fetchReportDetail(id: string): Promise<ReportDetail> {
  const sb = client()
  const { data, error } = await sb.rpc('my_report_detail', { p_report_id: id })
  if (error) fail(error.message)
  const { media, events, ...report } = data as DetailRow
  const { photoUrls, videoUrl } = await signMedia(sb, media)
  return {
    ...report,
    events: [...events].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    photoUrls,
    videoUrl,
  }
}

/** Short-lived signed URLs for a report's photos (report-media) and video (report-videos). */
export async function signMedia(
  sb: SupabaseClient,
  media: { storage_path: string; media_type?: 'photo' | 'video' }[],
): Promise<{ photoUrls: string[]; videoUrl: string | null }> {
  const photos = media.filter((m) => (m.media_type ?? 'photo') === 'photo').map((m) => m.storage_path)
  const video = media.find((m) => m.media_type === 'video')?.storage_path
  let photoUrls: string[] = []
  if (photos.length > 0) {
    const signed = await sb.storage.from(MEDIA_BUCKET).createSignedUrls(photos, SIGNED_URL_SECONDS)
    photoUrls = (signed.data ?? []).flatMap((s) => (s.signedUrl ? [s.signedUrl] : []))
  }
  let videoUrl: string | null = null
  if (video) {
    const signed = await sb.storage.from(VIDEO_BUCKET).createSignedUrl(video, SIGNED_URL_SECONDS)
    videoUrl = signed.data?.signedUrl ?? null
  }
  return { photoUrls, videoUrl }
}

/** Reports in the resident's own and followed barangays (no device location is sent). */
export async function fetchNearbyReports(): Promise<NearbyReport[]> {
  const { data, error } = await client().rpc('nearby_reports')
  if (error) fail(error.message)
  return data as NearbyReport[]
}

export async function castVote(reportId: string, vote: VoteType): Promise<VoteResult> {
  const { data, error } = await client().rpc('cast_vote', { p_report_id: reportId, p_vote: vote })
  if (error) fail(error.message)
  return (data as VoteResult[])[0]
}

export async function withdrawVote(reportId: string): Promise<VoteResult> {
  const { data, error } = await client().rpc('withdraw_vote', { p_report_id: reportId })
  if (error) fail(error.message)
  return (data as VoteResult[])[0]
}
