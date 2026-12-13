import i18n from '../../i18n'
import type { VideoAttachment } from './types'

/** Must match the report-videos bucket and the report_media constraint. */
export const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024
export const MAX_VIDEO_SECONDS = 60

type VideoType = (typeof ALLOWED_VIDEO_TYPES)[number]

const EXTENSION_TYPES: Record<string, VideoType> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
const TYPE_EXTENSIONS: Record<VideoType, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }

/** File name extension used in storage for a video type. */
export function videoExtension(type: VideoType): string {
  return TYPE_EXTENSIONS[type]
}

/**
 * The video's MIME type, or null when the format is not accepted. Some
 * phones leave File.type empty for .mov files, so the extension is used then.
 */
export function videoTypeOf(file: Blob & { name?: string }): VideoType | null {
  const declared = file.type.toLowerCase().split(';')[0].trim()
  if ((ALLOWED_VIDEO_TYPES as readonly string[]).includes(declared)) return declared as VideoType
  if (declared) return null
  const extension = file.name?.split('.').pop()?.toLowerCase() ?? ''
  return EXTENSION_TYPES[extension] ?? null
}

/** Rounds up to 0.1 s so a 60.04 s clip is not stored as 60.0 s. */
export function roundDuration(seconds: number): number {
  return Math.ceil(seconds * 10) / 10
}

/**
 * Reads the duration from the video's metadata in the browser (no upload).
 * WebM files recorded in the browser may report an infinite duration until
 * the player seeks to the end, so that case seeks first.
 */
export function readVideoDuration(file: Blob, timeoutMs = 15000): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    const finish = (action: () => void) => {
      window.clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      action()
    }
    const timer = window.setTimeout(() => finish(() => reject(new Error('metadata timeout'))), timeoutMs)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration)) {
        finish(() => resolve(video.duration))
        return
      }
      video.ondurationchange = () => {
        if (Number.isFinite(video.duration)) finish(() => resolve(video.duration))
      }
      video.currentTime = Number.MAX_SAFE_INTEGER
    }
    video.onerror = () => finish(() => reject(new Error('unreadable video')))
    video.src = url
  })
}

async function bytes(blob: Blob, start: number, length: number): Promise<DataView> {
  return new DataView(await blob.slice(start, start + length).arrayBuffer())
}

function boxType(view: DataView, at: number): string {
  return String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3))
}

/**
 * Reads the duration of an MP4 or MOV file from its movie header ("mvhd"
 * box) without decoding any video, so it works for every codec (for example
 * HEVC from iPhones, which many desktop browsers cannot play). Only the box
 * headers and the "moov" box are read, not the whole file. Returns null when
 * the file has no readable header.
 */
export async function readMp4Duration(file: Blob): Promise<number | null> {
  let offset = 0
  while (offset + 8 <= file.size) {
    const head = await bytes(file, offset, 16)
    let size = head.getUint32(0)
    let headerSize = 8
    if (size === 1 && head.byteLength >= 16) {
      size = Number(head.getBigUint64(8))
      headerSize = 16
    } else if (size === 0) {
      size = file.size - offset
    }
    if (size < headerSize) return null
    if (boxType(head, 4) === 'moov') {
      const moov = await bytes(file, offset + headerSize, Math.min(size - headerSize, 8 * 1024 * 1024))
      for (let p = 0; p + 8 <= moov.byteLength; ) {
        const childSize = moov.getUint32(p)
        if (boxType(moov, p + 4) === 'mvhd') {
          const version = moov.getUint8(p + 8)
          const timescale = version === 1 ? moov.getUint32(p + 28) : moov.getUint32(p + 20)
          const duration = version === 1 ? Number(moov.getBigUint64(p + 32)) : moov.getUint32(p + 24)
          return timescale > 0 ? duration / timescale : null
        }
        if (childSize < 8) return null
        p += childSize
      }
      return null
    }
    offset += size
  }
  return null
}

/** MP4 and MOV: the file header first; WebM (and unreadable headers): the browser's player. */
export async function readDuration(file: Blob & { name?: string }): Promise<number> {
  const type = videoTypeOf(file)
  if (type === 'video/mp4' || type === 'video/quicktime') {
    const fromHeader = await readMp4Duration(file).catch(() => null)
    if (fromHeader !== null && Number.isFinite(fromHeader)) return fromHeader
  }
  return readVideoDuration(file)
}

export type VideoCheck = { ok: true; video: VideoAttachment } | { ok: false; error: string }

/** Checks format, size, and duration before the video is attached to a report. */
export async function checkVideo(
  file: Blob & { name?: string },
  read: (file: Blob) => Promise<number> = readDuration,
): Promise<VideoCheck> {
  const mimeType = videoTypeOf(file)
  if (!mimeType) return { ok: false, error: i18n.t('resident.report.video.errors.format') }
  if (file.size === 0) return { ok: false, error: i18n.t('resident.report.video.errors.empty') }
  if (file.size > MAX_VIDEO_BYTES) return { ok: false, error: i18n.t('resident.report.video.errors.size') }

  let seconds: number
  try {
    seconds = await read(file)
  } catch {
    return { ok: false, error: i18n.t('resident.report.video.errors.unreadable') }
  }
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { ok: false, error: i18n.t('resident.report.video.errors.unreadable') }
  }
  const durationSeconds = roundDuration(seconds)
  if (durationSeconds > MAX_VIDEO_SECONDS) {
    return { ok: false, error: i18n.t('resident.report.video.errors.duration', { max: MAX_VIDEO_SECONDS }) }
  }
  return { ok: true, video: { blob: file, mimeType, sizeBytes: file.size, durationSeconds } }
}
