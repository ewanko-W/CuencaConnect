import { Camera, CheckCircle2, Construction, LocateFixed, X } from 'lucide-react'
import { ReporterPrivacyNote } from '../../components/reports/ReporterPrivacyNote'
import { Trans, useTranslation } from 'react-i18next'
import { translateServerError } from '../../lib/serverErrors'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LocationPicker } from '../../components/map/LocationPicker'
import { VerificationGate } from '../../components/VerificationGate'
import { CategoryPicker } from '../../components/reports/CategoryPicker'
import { EmergencyHotlines } from '../../components/reports/EmergencyHotlines'
import { VideoField } from '../../components/reports/VideoField'
import { fetchBarangays } from '../../lib/auth/api'
import { useAuth } from '../../lib/auth/AuthContext'
import { CUENCA_CENTER, isWithinCuenca, type LatLng } from '../../lib/geo/cuenca'
import { describeAccuracy, isUsableFix, useGeolocation } from '../../lib/geo/useGeolocation'
import { prepareImage } from '../../lib/reports/image'
import { validatePhoto } from '../../lib/reports/photoValidation'
import { useOutbox } from '../../lib/reports/OutboxContext'
import { castVote } from '../../lib/reports/api'
import { submitOrSave } from '../../lib/reports/submitOrSave'
import { isOffline } from '../../lib/network'
import { logTiming } from '../../lib/timing/logger'
import { useAsyncData } from '../../lib/useAsyncData'
import type { LocationSource, ReportCategory, ReportDraft, ReportType, VideoAttachment } from '../../lib/reports/types'
import {
  DESCRIPTION_MAX,
  MAX_PHOTOS,
  validateReportForm,
  type ReportFormErrors,
} from '../../lib/reports/validation'
import { SimilarReportsCard } from './SimilarReportsCard'
import { useSimilarReports } from './useSimilarReports'

interface Photo {
  blob: Blob
  url: string
}

/**
 * The two report forms: /app/report/emergency (MDRRMO, BFP, PNP) and
 * /app/report/issue (MHO, MEO, MENRO). Both use the same form; the type
 * decides the categories offered and the guidance shown.
 */
export function NewReportPage({ type }: { type: ReportType }) {
  const { t } = useTranslation()
  const emergency = type === 'emergency'
  return (
    <section className="stack">
      <h1>{t(emergency ? 'resident.report.emergencyTitle' : 'resident.report.issueTitle')}</h1>
      {emergency ? (
        <>
          <section className="card stack" aria-labelledby="hotlines-title">
            <h2 id="hotlines-title">{t('resident.report.hotlines.title')}</h2>
            <p className="small">{t('resident.report.hotlines.intro')}</p>
            <EmergencyHotlines />
          </section>
          <Link to="/app/report/issue" className="with-icon small">
            <Construction size={16} aria-hidden="true" />
            {t('resident.report.switchToIssue')}
          </Link>
        </>
      ) : (
        <p className="alert alert--warning">
          <Trans
            i18nKey="resident.report.issueNote"
            components={{ emergencyLink: <Link to="/app/report/emergency" />, directoryLink: <Link to="/app/directory" /> }}
          />
        </p>
      )}
      <VerificationGate feature="reporting">
        {/* A new form (empty state) for each type. */}
        <ReportForm key={type} type={type} />
      </VerificationGate>
    </section>
  )
}

function ReportForm({ type }: { type: ReportType }) {
  const { t } = useTranslation()
  const { session, profile } = useAuth()
  const barangays = useAsyncData(fetchBarangays, [])
  const [barangayId, setBarangayId] = useState<number | null>(profile?.barangay_id ?? null)
  const outbox = useOutbox()
  const navigate = useNavigate()
  const { state: geo, locate, fix: rawFix } = useGeolocation({ auto: true })
  // An approximate (network-based) fix is shown as a hint, never used as the pin.
  const gpsFix = isUsableFix(rawFix) ? rawFix : null
  const approximateFix = rawFix && !gpsFix ? rawFix : null

  // The pin follows the GPS fix until the user drags it or taps the map.
  const [manualLocation, setManualLocation] = useState<LatLng | null>(null)
  const location: LatLng | null = manualLocation ?? (gpsFix ? { lat: gpsFix.lat, lng: gpsFix.lng } : null)
  const locationSource: LocationSource = manualLocation ? (gpsFix ? 'adjusted' : 'manual') : 'gps'
  const [categories, setCategories] = useState<ReportCategory[]>([])
  const [video, setVideo] = useState<VideoAttachment | null>(null)
  const [videoProgress, setVideoProgress] = useState<number | null>(null)
  const [description, setDescription] = useState('')
  const [photos, setPhotos] = useState<Photo[]>([])
  const [errors, setErrors] = useState<ReportFormErrors>({})
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // Similar open reports (background check; never blocks sending).
  const similar = useSimilarReports(location, categories, barangayId)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [confirmedInstead, setConfirmedInstead] = useState(false)

  async function confirmInstead(reportId: string) {
    setConfirmingId(reportId)
    setConfirmError(null)
    try {
      await castVote(reportId, 'confirm')
      setConfirmedInstead(true)
    } catch (err) {
      setConfirmError(err instanceof Error ? translateServerError(err.message) : t('votes.notSaved'))
    } finally {
      setConfirmingId(null)
    }
  }

  const locateMe = useCallback(() => {
    setManualLocation(null) // follow the new GPS fix
    void locate()
  }, [locate])

  // Free object URLs for photo previews when leaving the page.
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), [])

  const moveLocation = useCallback((p: LatLng) => setManualLocation(p), [])

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, MAX_PHOTOS - photos.length)
    event.target.value = '' // allow taking the same photo again
    const prepared = await Promise.all(files.map((f) => prepareImage(f)))
    const problems = prepared.map(validatePhoto).filter((p): p is string => p !== null)
    setPhotoError(problems[0] ?? null)
    const accepted = prepared.filter((blob) => validatePhoto(blob) === null)
    setPhotos((current) => [...current, ...accepted.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))])
  }

  function removePhoto(index: number) {
    setPhotos((current) => {
      URL.revokeObjectURL(current[index].url)
      return current.filter((_, i) => i !== index)
    })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const tappedAt = Date.now() // timing log: the moment Send was tapped
    setSubmitError(null)
    const found = validateReportForm({ categories, description, location, photoCount: photos.length })
    setErrors(found)
    if (Object.keys(found).length > 0 || !location || !session) return

    const draft: ReportDraft = {
      clientUuid: crypto.randomUUID(),
      userId: session.user.id,
      reportType: type,
      categories,
      description: description.trim(),
      lat: location.lat,
      lng: location.lng,
      accuracy: locationSource === 'gps' && gpsFix ? gpsFix.accuracy : null,
      locationSource,
      barangayId,
      photos: photos.map((p) => p.blob),
      video,
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastError: null,
      similarWarningShown: similar.length > 0,
    }
    logTiming({
      subjectType: 'report',
      event: 'report_send_tapped',
      clientRef: draft.clientUuid,
      queuedOffline: isOffline(),
      reportType: type,
      at: tappedAt,
    })

    setSubmitting(true)
    try {
      const outcome = await submitOrSave(draft, undefined, {
        onVideoProgress: video ? setVideoProgress : undefined,
      })
      if (outcome.kind === 'sent') {
        navigate(`/app/reports/${outcome.reportId}`, { state: { justSubmitted: true } })
      } else {
        await outbox.refresh()
        setSavedMessage(outcome.message)
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? translateServerError(err.message) : t('resident.report.sendFailed'))
    } finally {
      setSubmitting(false)
      setVideoProgress(null)
    }
  }

  if (confirmedInstead) {
    return (
      <div className="card stack" role="status">
        <h2 className="with-icon">
          <CheckCircle2 size={22} aria-hidden="true" />
          <span>{t('resident.report.similar.confirmedTitle')}</span>
        </h2>
        <p>{t('resident.report.similar.confirmedBody')}</p>
        <Link className="button button--primary" to="/app">
          {t('resident.report.similar.backHome')}
        </Link>
      </div>
    )
  }

  if (savedMessage) {
    return (
      <div className="card stack" role="status">
        <h2>{t('resident.report.savedTitle')}</h2>
        <p>{t('resident.report.savedBody', { message: savedMessage })}</p>
        <Link className="button button--primary" to="/app/reports">
          {t('resident.report.goToMyReports')}
        </Link>
      </div>
    )
  }

  const outsideCuenca = location !== null && !isWithinCuenca(location)

  return (
    <form className="stack report-form" onSubmit={handleSubmit} noValidate>
      {/* 1. Location */}
      <fieldset className="card">
        <legend>{t('resident.report.where')}</legend>
        <LocationPicker
          value={location}
          accuracy={locationSource === 'gps' && gpsFix ? gpsFix.accuracy : null}
          recenterOn={gpsFix}
          fallbackCenter={CUENCA_CENTER}
          onChange={moveLocation}
        />
        <div className="location-status" aria-live="polite">
          {geo.status === 'locating' && <p className="muted small">{t('resident.report.locating')}</p>}
          {geo.status === 'error' && <p className="alert alert--warning small">{geo.message}</p>}
          {approximateFix && !manualLocation && (
            <p className="alert alert--warning small">
              {t('resident.report.approximate', { accuracy: describeAccuracy(approximateFix.accuracy) })}
            </p>
          )}
          {location && (
            <p className="muted small">
              {locationSource === 'gps' && gpsFix
                ? t('resident.report.gpsLocation', { meters: Math.round(gpsFix.accuracy) })
                : t('resident.report.manualPin')}
            </p>
          )}
          {!location && geo.status !== 'locating' && (
            <p className="muted small">{t('resident.report.tapToPlace')}</p>
          )}
          {outsideCuenca && <p className="field-error small">{t('resident.report.outsideCuenca')}</p>}
          {errors.location && <p className="field-error small">{errors.location}</p>}
        </div>
        <button type="button" className="button button--small" onClick={locateMe}>
          <LocateFixed size={18} aria-hidden="true" />
          {t('resident.report.useMyLocation')}
        </button>
        <label className="field">
          <span>{t('resident.report.barangay')}</span>
          <select
            value={barangayId ?? ''}
            onChange={(e) => setBarangayId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">{t('resident.report.barangayNotSure')}</option>
            {(barangays.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      {/* 2. Photo */}
      <fieldset className="card">
        <legend>{t('resident.report.photo', { max: MAX_PHOTOS })}</legend>
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept="image/*"
          capture="environment"
          aria-label={t('resident.report.takePhotoLabel')}
          onChange={(e) => void addPhotos(e)}
        />
        <div className="photo-grid">
          {photos.map((photo, i) => (
            <figure key={photo.url} className="photo-thumb">
              <img src={photo.url} alt={t('resident.report.photoAlt', { number: i + 1 })} />
              <button type="button" className="photo-thumb__remove" onClick={() => removePhoto(i)} aria-label={t('resident.report.removePhoto', { number: i + 1 })}>
                <X size={18} aria-hidden="true" />
              </button>
            </figure>
          ))}
        </div>
        {photoError && (
          <p className="field-error small" role="alert">
            {photoError}
          </p>
        )}
        {photos.length < MAX_PHOTOS && (
          <button type="button" className="button" onClick={() => fileInput.current?.click()}>
            <Camera size={18} aria-hidden="true" />
            {t('resident.report.takePhoto')}
          </button>
        )}
      </fieldset>

      {/* 3. Video */}
      <VideoField value={video} onChange={setVideo} progress={videoProgress} />

      {/* 4. Categories */}
      <CategoryPicker
        legend={t(type === 'emergency' ? 'resident.report.whatHappened' : 'resident.report.whatIsTheIssue')}
        type={type}
        value={categories}
        onChange={setCategories}
        error={errors.categories}
      />
      {categories.includes('health_sanitation') && (
        <p className="alert alert--warning small" role="note">
          {t('resident.report.healthHint')}
        </p>
      )}

      {/* 5. Description */}
      <fieldset className="card">
        <legend>{t('resident.report.describe')}</legend>
        <label className="field">
          <span className="visually-hidden">{t('resident.report.description')}</span>
          <textarea
            rows={4}
            maxLength={DESCRIPTION_MAX}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('resident.report.descriptionPlaceholder')}
            aria-invalid={Boolean(errors.description)}
          />
        </label>
        <p className="muted small">
          {t('resident.report.descriptionHint', { count: description.trim().length, max: DESCRIPTION_MAX })}
        </p>
        {errors.description && <p className="field-error small">{errors.description}</p>}
      </fieldset>

      {submitError && (
        <p className="alert alert--error" role="alert">
          {submitError}
        </p>
      )}

      <ReporterPrivacyNote />
      {similar.length > 0 ? (
        <SimilarReportsCard
          items={similar}
          submitting={submitting}
          confirmingId={confirmingId}
          error={confirmError}
          onConfirm={(id) => void confirmInstead(id)}
        />
      ) : (
        <button type="submit" className="button button--primary button--block" disabled={submitting}>
          {submitting ? t('resident.report.sending') : t('resident.report.send')}
        </button>
      )}
    </form>
  )
}
