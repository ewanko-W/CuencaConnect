import { BadgeCheck, Camera, Clock, IdCard, ImageUp, ShieldCheck, X, XCircle } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAuth } from '../../lib/auth/AuthContext'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { fetchIdTypes, fetchMyVerification, prepareIdPhoto, submitVerification } from '../../lib/verification/api'
import { useVerificationUpdates } from '../../lib/verification/VerificationUpdatesContext'
import { useOnlineStatus } from '../../pwa/useOnlineStatus'

interface Photo {
  blob: Blob
  url: string
}

/**
 * ID verification for residents: choose an ID type, take or upload the
 * front photo (the back is optional), and submit for review. Shows the
 * current status; a rejection shows the admin's reason and lets the
 * resident submit again. Online only: the photos are re-encoded on the
 * device (removing hidden location data), uploaded to the resident's own
 * folder in a private bucket, and never saved on the device.
 */
export function VerifyPage() {
  const { t } = useTranslation()
  const { profile, session, refreshProfile } = useAuth()
  const { version, markRead } = useVerificationUpdates()
  const mine = useAsyncData(fetchMyVerification, [version])
  const [resubmitting, setResubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const status = profile?.verification_status ?? 'unverified'

  // Opening this page counts as reading the decision notification.
  useEffect(() => {
    markRead()
  }, [markRead, version])

  if (profile && profile.role !== 'resident') {
    return (
      <section className="stack">
        <h1>{t('resident.verify.title')}</h1>
        <p className="card">{t('resident.verify.residentsOnly')}</p>
      </section>
    )
  }

  const latest = mine.data
  const showForm = status === 'unverified' || (status === 'rejected' && resubmitting)

  return (
    <section className="stack verify-page">
      <h1>{t('resident.verify.title')}</h1>
      {sent && (
        <p className="alert alert--success" role="status">
          {t('resident.verify.sent')}
        </p>
      )}
      <StatusCard
        status={status}
        typeName={latest?.id_type_name ?? null}
        submittedAt={latest?.submitted_at ?? null}
        reviewedAt={latest?.reviewed_at ?? null}
        reason={latest?.status === 'rejected' ? latest.rejection_reason : null}
        onSubmitAgain={status === 'rejected' && !resubmitting ? () => setResubmitting(true) : undefined}
      />
      {mine.error && <p className="alert alert--error small">{mine.error}</p>}
      {showForm && session && (
        <VerificationForm
          userId={session.user.id}
          onCancel={status === 'rejected' ? () => setResubmitting(false) : undefined}
          onSent={() => {
            setSent(true)
            setResubmitting(false)
            refreshProfile()
            mine.reload()
          }}
        />
      )}
      <WhatWeStore />
    </section>
  )
}

function StatusCard({
  status,
  typeName,
  submittedAt,
  reviewedAt,
  reason,
  onSubmitAgain,
}: {
  status: 'unverified' | 'pending' | 'approved' | 'rejected'
  typeName: string | null
  submittedAt: string | null
  reviewedAt: string | null
  reason: string | null
  onSubmitAgain?: () => void
}) {
  const { t } = useTranslation()
  const Icon = status === 'approved' ? BadgeCheck : status === 'pending' ? Clock : status === 'rejected' ? XCircle : IdCard
  return (
    <section className={`card stack status-card status-card--${status}`} aria-labelledby="verify-status-title">
      <h2 id="verify-status-title" className="with-icon">
        <Icon size={22} aria-hidden="true" />
        {t(`resident.verify.status.${status}.title`)}
      </h2>
      <p>{t(`resident.verify.status.${status}.body`)}</p>
      {typeName && status !== 'unverified' && (
        <dl className="details small">
          <dt>{t('resident.verify.idType')}</dt>
          <dd>{typeName}</dd>
          {submittedAt && (
            <>
              <dt>{t('resident.verify.submittedAt')}</dt>
              <dd>{formatDateTime(submittedAt)}</dd>
            </>
          )}
          {reviewedAt && status !== 'pending' && (
            <>
              <dt>{t('resident.verify.reviewedAt')}</dt>
              <dd>{formatDateTime(reviewedAt)}</dd>
            </>
          )}
        </dl>
      )}
      {status === 'rejected' && reason && (
        <p className="alert alert--error">
          <strong>{t('resident.verify.reason')}</strong> {reason}
        </p>
      )}
      {status === 'approved' && (
        <p>
          <Link to="/app">{t('resident.verify.backHome')}</Link>
        </p>
      )}
      {onSubmitAgain && (
        <div>
          <button type="button" className="button button--primary" onClick={onSubmitAgain}>
            {t('resident.verify.submitAgain')}
          </button>
        </div>
      )}
    </section>
  )
}

function WhatWeStore() {
  const { t } = useTranslation()
  return (
    <section className="card stack" aria-labelledby="verify-privacy-title">
      <h2 id="verify-privacy-title" className="with-icon">
        <ShieldCheck size={22} aria-hidden="true" />
        {t('resident.verify.privacyTitle')}
      </h2>
      <ul className="small">
        <li>{t('resident.verify.privacyStored')}</li>
        <li>{t('resident.verify.privacyNumber')}</li>
        <li>{t('resident.verify.privacyDeleted')}</li>
        <li>{t('resident.verify.privacyViewers')}</li>
      </ul>
    </section>
  )
}

function VerificationForm({
  userId,
  onSent,
  onCancel,
}: {
  userId: string
  onSent: () => void
  onCancel?: () => void
}) {
  const { t } = useTranslation()
  const online = useOnlineStatus()
  const types = useAsyncData(fetchIdTypes, [])
  const [typeId, setTypeId] = useState('')
  const [front, setFront] = useState<Photo | null>(null)
  const [back, setBack] = useState<Photo | null>(null)
  const [errors, setErrors] = useState<{ type?: string; front?: string }>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found: { type?: string; front?: string } = {}
    if (!typeId) found.type = t('resident.verify.errors.type')
    if (!front) found.front = t('resident.verify.errors.front')
    setErrors(found)
    setSubmitError(null)
    if (found.type || found.front || !front) return
    if (!online) {
      setSubmitError(t('resident.verify.offline'))
      return
    }
    setBusy(true)
    try {
      await submitVerification({ userId, idTypeId: Number(typeId), front: front.blob, back: back?.blob ?? null })
      onSent()
    } catch (err) {
      setSubmitError(err instanceof Error ? translateServerError(err.message) : t('resident.verify.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate aria-labelledby="verify-form-title">
      <h2 id="verify-form-title">{t('resident.verify.formTitle')}</h2>
      <p className="muted small">{t('resident.verify.formIntro')}</p>
      {!online && (
        <p className="alert alert--warning small" role="status">
          {t('resident.verify.offline')}
        </p>
      )}
      <label className="field">
        <span>{t('resident.verify.idType')}</span>
        <select
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          required
          aria-invalid={errors.type ? true : undefined}
          aria-describedby={errors.type ? 'verify-type-error' : undefined}
        >
          <option value="">{t('resident.verify.chooseType')}</option>
          {(types.data ?? []).map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
        {errors.type && (
          <span id="verify-type-error" className="field-error small">
            {errors.type}
          </span>
        )}
      </label>
      {types.error && <p className="alert alert--error small">{types.error}</p>}

      <PhotoField
        side="front"
        photo={front}
        onChange={setFront}
        error={errors.front}
      />
      <PhotoField side="back" photo={back} onChange={setBack} />

      <p className="muted small">{t('resident.verify.ownIdOnly')}</p>
      {submitError && (
        <p className="alert alert--error small" role="alert">
          {submitError}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('resident.verify.submitting') : t('resident.verify.submit')}
        </button>
        {onCancel && (
          <button type="button" className="button" onClick={onCancel} disabled={busy}>
            {t('common.cancel')}
          </button>
        )}
      </div>
    </form>
  )
}

/** One side of the ID: take a photo with the camera or upload one, with a preview. */
function PhotoField({
  side,
  photo,
  onChange,
  error,
}: {
  side: 'front' | 'back'
  photo: Photo | null
  onChange: (photo: Photo | null) => void
  error?: string
}) {
  const { t } = useTranslation()
  const camera = useRef<HTMLInputElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const label = t(`resident.verify.${side}Name`)
  const errorId = `verify-${side}-error`

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url)
  }, [photo])

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // allow choosing the same photo again
    if (!file) return
    setProblem(null)
    setPreparing(true)
    try {
      const blob = await prepareIdPhoto(file)
      onChange({ blob, url: URL.createObjectURL(blob) })
    } catch (err) {
      setProblem(err instanceof Error ? err.message : t('resident.verify.failed'))
    } finally {
      setPreparing(false)
    }
  }

  const message = problem ?? error
  return (
    <fieldset className="id-photo" aria-describedby={message ? errorId : undefined}>
      <legend>{t(`resident.verify.${side}`)}</legend>
      <p className="muted small">{t(`resident.verify.${side}Hint`)}</p>
      <input
        ref={camera}
        className="visually-hidden"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-label={t('resident.verify.takePhotoLabel', { side: label })}
        onChange={(e) => void choose(e)}
      />
      <input
        ref={upload}
        className="visually-hidden"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        tabIndex={-1}
        aria-label={t('resident.verify.uploadPhotoLabel', { side: label })}
        onChange={(e) => void choose(e)}
      />
      {photo && (
        <figure className="id-photo__preview">
          <img src={photo.url} alt={t('resident.verify.previewAlt', { side: label })} />
          <button
            type="button"
            className="photo-thumb__remove"
            onClick={() => onChange(null)}
            aria-label={t('resident.verify.removePhoto', { side: label })}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </figure>
      )}
      <div className="button-row">
        <button type="button" className="button with-icon" onClick={() => camera.current?.click()} disabled={preparing}>
          <Camera size={18} aria-hidden="true" />
          {photo ? t('resident.verify.retakePhoto') : t('resident.verify.takePhoto')}
        </button>
        <button type="button" className="button with-icon" onClick={() => upload.current?.click()} disabled={preparing}>
          <ImageUp size={18} aria-hidden="true" />
          {t('resident.verify.uploadPhoto')}
        </button>
      </div>
      {preparing && (
        <p className="muted small" role="status">
          {t('resident.verify.preparing')}
        </p>
      )}
      {message && (
        <p id={errorId} className="field-error small" role="alert">
          {message}
        </p>
      )}
    </fieldset>
  )
}
