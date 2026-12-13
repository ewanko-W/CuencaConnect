import { Video, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { VideoAttachment } from '../../lib/reports/types'
import { checkVideo, MAX_VIDEO_SECONDS } from '../../lib/reports/videoValidation'

/**
 * Optional video (one per report). The format, size, and duration are
 * checked on the device before anything is uploaded. Without a `capture`
 * attribute, phones offer both recording and choosing an existing clip.
 */
export function VideoField({
  value,
  onChange,
  progress,
}: {
  value: VideoAttachment | null
  onChange: (video: VideoAttachment | null) => void
  /** Upload progress from 0 to 1 while sending, otherwise null. */
  progress: number | null
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // One object URL per attached video, released when it changes or the form closes.
  const previewUrl = useMemo(() => (value ? URL.createObjectURL(value.blob) : null), [value])
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    },
    [previewUrl],
  )

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setChecking(true)
    setError(null)
    const result = await checkVideo(file)
    setChecking(false)
    if (result.ok) onChange(result.video)
    else setError(result.error)
  }

  return (
    <fieldset className="card">
      <legend>{t('resident.report.video.legend', { seconds: MAX_VIDEO_SECONDS })}</legend>
      <p className="muted small">{t('resident.report.video.hint')}</p>
      <input
        ref={input}
        className="visually-hidden"
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        aria-label={t('resident.report.video.choose')}
        onChange={(e) => void choose(e)}
      />
      {value && previewUrl && (
        <div className="stack video-attachment">
          <video
            className="video-player"
            src={previewUrl}
            controls
            playsInline
            preload="metadata"
            aria-label={t('resident.report.video.previewLabel')}
          />
          <p className="small">
            {t('resident.report.video.attached', {
              seconds: value.durationSeconds,
              size: (value.sizeBytes / (1024 * 1024)).toFixed(1),
            })}
          </p>
          {progress === null && (
            <button type="button" className="button button--small" onClick={() => onChange(null)}>
              <X size={18} aria-hidden="true" />
              {t('resident.report.video.remove')}
            </button>
          )}
        </div>
      )}
      {progress !== null && (
        <label className="field">
          <span className="small">{t('resident.report.video.uploading', { percent: Math.round(progress * 100) })}</span>
          <progress max={1} value={progress} />
        </label>
      )}
      {checking && (
        <p className="muted small" role="status">
          {t('resident.report.video.checking')}
        </p>
      )}
      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}
      {!value && !checking && (
        <button type="button" className="button" onClick={() => input.current?.click()}>
          <Video size={18} aria-hidden="true" />
          {t('resident.report.video.choose')}
        </button>
      )}
    </fieldset>
  )
}
