import { ArrowLeft, Check, ImageOff, RefreshCw, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { IdImageSide } from '../../../supabase/functions/_shared/idImage'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import {
  IdImageError,
  fetchIdImageUrl,
  fetchVerificationDetail,
  reviewVerification,
  type VerificationDecision,
  type VerificationDetail,
} from '../../lib/verification/adminApi'
import type { VerificationListState } from './AdminVerificationsPage'

const REASON_MAX = 500

/**
 * /admin/verifications/:id: one ID verification. The images are loaded
 * only when the admin asks, through the id-image-url Edge Function (one
 * audit_log row per view; the link expires after about a minute). Approve,
 * or Reject with a required reason; a decided verification is read-only.
 */
export function AdminVerificationReviewPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const detail = useAsyncData(() => fetchVerificationDetail(id), [id])
  const v = detail.data

  return (
    <section className="stack">
      <Link to="/admin/verifications" className="back-link">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('admin.verifications.back')}
      </Link>
      {detail.loading && !v && <p role="status">{t('admin.verifications.loading')}</p>}
      {detail.error && (
        <p className="alert alert--error" role="alert">
          {detail.error}
        </p>
      )}
      {!detail.loading && !detail.error && !v && <p>{t('admin.verifications.notFound')}</p>}
      {v && (
        <>
          <header className="page-header">
            <h1>{t('admin.verifications.reviewTitle', { name: v.display_name })}</h1>
            <p className="muted">{t('admin.verifications.reviewIntro')}</p>
          </header>
          <dl className="card details">
            <dt>{t('admin.verifications.resident')}</dt>
            <dd>{v.display_name}</dd>
            <dt>{t('admin.verifications.barangay')}</dt>
            <dd>{v.barangay_name ?? t('admin.verifications.noBarangay')}</dd>
            <dt>{t('admin.verifications.idType')}</dt>
            <dd>{v.id_type_name}</dd>
            <dt>{t('admin.verifications.submitted')}</dt>
            <dd>{formatDateTime(v.submitted_at)}</dd>
            <dt>{t('admin.verifications.status')}</dt>
            <dd>{t(`admin.verifications.statuses.${v.status}`)}</dd>
            {v.reviewed_at && (
              <>
                <dt>{t('admin.verifications.reviewed')}</dt>
                <dd>
                  {formatDateTime(v.reviewed_at)}
                  {v.reviewer_name && ` (${v.reviewer_name})`}
                </dd>
              </>
            )}
            {v.rejection_reason && (
              <>
                <dt>{t('admin.verifications.reason')}</dt>
                <dd>{v.rejection_reason}</dd>
              </>
            )}
          </dl>

          <section className="stack" aria-labelledby="id-images-title">
            <h2 id="id-images-title">{t('admin.verifications.images')}</h2>
            <p className="muted small">{t('admin.verifications.imagesNote')}</p>
            <div className="id-images">
              <IdImage verification={v} side="front" />
              {v.has_back && <IdImage verification={v} side="back" />}
            </div>
          </section>

          {v.status === 'pending' ? <DecisionForm verification={v} /> : <p className="muted">{t('admin.verifications.decidedNote')}</p>}
        </>
      )}
    </section>
  )
}

type ImageState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'shown'; url: string }
  | { kind: 'expired' }
  | { kind: 'deleted' }
  | { kind: 'error'; message: string }

/** One side of the ID, loaded on demand; the link is dropped when it expires. */
function IdImage({ verification, side }: { verification: VerificationDetail; side: IdImageSide }) {
  const { t } = useTranslation()
  const purged = verification.images_purged_at !== null
  const [state, setState] = useState<ImageState>(purged ? { kind: 'deleted' } : { kind: 'idle' })
  const label = t(`admin.verifications.side.${side}`)
  const sideName = t(`admin.verifications.sideName.${side}`)

  // A signed URL lasts about 60 seconds: forget it then, so the page never
  // shows a broken image and the admin reloads it (a new audited view).
  useEffect(() => {
    if (state.kind !== 'shown') return
    const timer = window.setTimeout(() => setState({ kind: 'expired' }), 55_000)
    return () => window.clearTimeout(timer)
  }, [state])

  async function load() {
    setState({ kind: 'loading' })
    try {
      const { url } = await fetchIdImageUrl(verification.id, side)
      setState({ kind: 'shown', url })
    } catch (err) {
      if (err instanceof IdImageError && err.code === 'image_deleted') setState({ kind: 'deleted' })
      else setState({ kind: 'error', message: err instanceof IdImageError ? t(`admin.verifications.imageErrors.${err.code}`) : t('admin.verifications.imageErrors.unavailable') })
    }
  }

  return (
    <figure className="id-image card stack">
      <figcaption>
        <strong>{label}</strong>
      </figcaption>
      {state.kind === 'shown' && (
        <img
          src={state.url}
          alt={t('admin.verifications.imageAlt', { side: label, name: verification.display_name })}
          referrerPolicy="no-referrer"
          onError={() => setState({ kind: 'expired' })}
        />
      )}
      {state.kind === 'deleted' && (
        <p className="with-icon muted" role="status">
          <ImageOff size={18} aria-hidden="true" />
          <span>{t('admin.verifications.imageDeleted')}</span>
        </p>
      )}
      {state.kind === 'expired' && <p className="muted small">{t('admin.verifications.imageExpired')}</p>}
      {state.kind === 'error' && (
        <p className="alert alert--error small" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'loading' && (
        <p className="muted small" role="status">
          {t('admin.verifications.imageLoading')}
        </p>
      )}
      {state.kind !== 'deleted' && (
        <div>
          <button
            type="button"
            className="button button--small with-icon"
            onClick={() => void load()}
            disabled={state.kind === 'loading'}
            aria-label={t(state.kind === 'idle' ? 'admin.verifications.loadImageLabel' : 'admin.verifications.reloadImageLabel', { side: sideName })}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {state.kind === 'idle' ? t('admin.verifications.loadImage') : t('admin.verifications.reloadImage')}
          </button>
        </div>
      )}
    </figure>
  )
}

function DecisionForm({ verification }: { verification: VerificationDetail }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function decide(decision: VerificationDecision) {
    setError(null)
    if (decision === 'reject') {
      if (!reason.trim()) {
        setReasonError(t('admin.verifications.reasonRequired'))
        return
      }
      setReasonError(null)
    }
    setBusy(true)
    try {
      await reviewVerification(verification.id, decision, decision === 'reject' ? reason.trim() : null)
      const state: VerificationListState = {
        decided: decision === 'approve' ? 'approved' : 'rejected',
        name: verification.display_name,
      }
      navigate('/admin/verifications', { state })
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
      setBusy(false)
    }
  }

  function submitReject(event: FormEvent) {
    event.preventDefault()
    void decide('reject')
  }

  return (
    <section className="card stack" aria-labelledby="decision-title">
      <h2 id="decision-title">{t('admin.verifications.decision')}</h2>
      <p className="muted small">{t('admin.verifications.decisionHint')}</p>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      {!rejecting ? (
        <div className="button-row">
          <button type="button" className="button button--primary with-icon" onClick={() => void decide('approve')} disabled={busy}>
            <Check size={18} aria-hidden="true" />
            {t('admin.verifications.approve')}
          </button>
          <button type="button" className="button with-icon" onClick={() => setRejecting(true)} disabled={busy}>
            <X size={18} aria-hidden="true" />
            {t('admin.verifications.reject')}
          </button>
        </div>
      ) : (
        <form className="stack" onSubmit={submitReject} noValidate>
          <label className="field">
            <span>{t('admin.verifications.reasonLabel')}</span>
            <textarea
              rows={3}
              value={reason}
              maxLength={REASON_MAX}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby="reject-reason-hint"
              required
            />
          </label>
          <p id="reject-reason-hint" className={reasonError ? 'field-error small' : 'muted small'}>
            {reasonError ?? t('admin.verifications.reasonHint')}
          </p>
          <div className="button-row">
            <button type="submit" className="button button--danger" disabled={busy}>
              {t('admin.verifications.confirmReject')}
            </button>
            <button
              type="button"
              className="button"
              onClick={() => {
                setRejecting(false)
                setReasonError(null)
              }}
              disabled={busy}
            >
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
