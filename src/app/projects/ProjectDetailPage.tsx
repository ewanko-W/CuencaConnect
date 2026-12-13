import { ArrowLeft, Bell, BellRing, CalendarDays, Landmark, MapPin } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { Marker } from 'react-leaflet'
import { ProgressBar } from '../../components/civic/ProgressBar'
import { ProjectStatusBadge } from '../../components/civic/ProjectStatusBadge'
import { StarRating } from '../../components/civic/StarRating'
import { BaseMap } from '../../components/map/BaseMap'
import { projectPinIcon } from '../../components/map/pinIcon'
import { useAuth } from '../../lib/auth/AuthContext'
import { civicImageUrl } from '../../lib/civic/civicMedia'
import {
  canRate,
  fetchMyRating,
  fetchProject,
  fetchRatingSummary,
  followProject,
  rateProject,
  unfollowProject,
} from '../../lib/civic/projects'
import type { ProjectDetail } from '../../lib/civic/types'
import { formatDate, formatPeso } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { RatingSummary } from './ProjectsPage'

export function ProjectDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data, error, loading, reload } = useAsyncData(() => fetchProject(id), [id])

  return (
    <section className="stack">
      <Link to="/app/projects" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('resident.projects.back')}
      </Link>
      {loading && !data && <p role="status">{t('resident.projects.loadingOne')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!loading && !error && !data && <p className="card">{t('resident.projects.notFound')}</p>}
      {data && <ProjectView key={data.id} project={data} />}
    </section>
  )
}

function ProjectView({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation()
  // [translation key, value, is a date]; empty values are left out.
  const facts = (
    [
      ['budget', project.budget !== null ? formatPeso(project.budget) : t('resident.projects.notListed'), false],
      ['fundSource', project.fund_source, false],
      ['contractor', project.contractor, false],
      ['office', project.office_name, false],
      ['startDate', project.start_date && formatDate(project.start_date), true],
      ['targetEndDate', project.target_end_date && formatDate(project.target_end_date), true],
      ['actualEndDate', project.actual_end_date && formatDate(project.actual_end_date), true],
    ] as const
  ).filter(([, value]) => value)

  return (
    <>
      <header className="stack-tight">
        <p className="badge-row">
          <ProjectStatusBadge status={project.status} />
        </p>
        <h1>{project.name}</h1>
        <p className="muted">
          {project.office_name} · {project.barangay_name ?? t('resident.projects.municipalWide')}
        </p>
      </header>

      <div className="card stack">
        <ProgressBar percent={project.percent_complete} />
        <p>{project.description}</p>
        <FollowButton project={project} />
      </div>

      <section className="card stack" aria-labelledby="budget-title">
        <h2 id="budget-title" className="with-icon">
          <Landmark size={20} aria-hidden="true" />
          {t('resident.projects.details')}
        </h2>
        <dl className="service-facts">
          {facts.map(([key, value, isDate]) => (
            <div key={key}>
              <dt>{t(`resident.projects.${key}`)}</dt>
              <dd className={isDate ? 'with-icon' : key === 'budget' ? 'project-budget' : undefined}>
                {isDate && <CalendarDays size={16} aria-hidden="true" />}
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card stack" aria-labelledby="location-title">
        <h2 id="location-title" className="with-icon">
          <MapPin size={20} aria-hidden="true" />
          {t('resident.projects.location')}
        </h2>
        <BaseMap center={{ lat: project.lat, lng: project.lng }} zoom={16} label={t('resident.projects.locationMapLabel')} className="map map--small">
          <Marker position={[project.lat, project.lng]} icon={projectPinIcon(project.status)} title={project.name} />
        </BaseMap>
      </section>

      {project.photos.length > 0 && (
        <section className="card stack" aria-labelledby="photos-title">
          <h2 id="photos-title">{t('resident.projects.photos')}</h2>
          <ul className="photo-grid">
            {project.photos.map((photo, index) => (
              <li key={photo.id}>
                <figure>
                  <img
                    src={civicImageUrl(photo.storage_path)}
                    alt={photo.caption ?? t('resident.projects.photoAlt', { number: index + 1, name: project.name })}
                    loading="lazy"
                  />
                  {photo.caption && <figcaption className="small">{photo.caption}</figcaption>}
                </figure>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card stack" aria-labelledby="updates-title">
        <h2 id="updates-title">{t('resident.projects.updates')}</h2>
        {project.updates.length === 0 ? (
          <p className="muted">{t('resident.projects.noUpdates')}</p>
        ) : (
          <ol className="timeline" aria-label={t('resident.projects.updatesLabel')}>
            {project.updates.map((u) => (
              <li key={u.id} className="timeline__step timeline__step--done">
                <span className="timeline__dot" aria-hidden="true" />
                <div>
                  <strong>{formatDate(u.update_date)}</strong>
                  <span className="muted small"> · {t('resident.projects.progress', { percent: u.percent_complete })}</span>
                  <p className="timeline__note">{u.note}</p>
                  {u.photo_path && (
                    <img
                      className="update-photo"
                      src={civicImageUrl(u.photo_path)}
                      alt={t('resident.projects.updatePhotoAlt', { date: formatDate(u.update_date) })}
                      loading="lazy"
                    />
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <RatingSection project={project} />
      <p className="muted small">{t('resident.projects.sampleNote')}</p>
    </>
  )
}

function FollowButton({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation()
  const [following, setFollowing] = useState(project.is_following)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    setBusy(true)
    setError(null)
    try {
      if (following) await unfollowProject(project.id)
      else await followProject(project.id)
      setFollowing(!following)
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack-tight">
      <button
        type="button"
        className={`button with-icon follow-button${following ? ' is-following' : ''}`}
        aria-pressed={following}
        disabled={busy}
        onClick={() => void toggle()}
      >
        {following ? <BellRing size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
        {following ? t('resident.projects.following') : t('resident.projects.follow')}
      </button>
      <span className="muted small">{t('resident.projects.followHint')}</span>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function RatingSection({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const verification = profile?.verification_status ?? 'unverified'
  const open = canRate(project.status)
  const mayRate = open && verification === 'approved'
  const mine = useAsyncData(() => (mayRate ? fetchMyRating(project.id) : Promise.resolve(null)), [project.id, mayRate])
  const [summary, setSummary] = useState({ average: project.rating_average, total: project.rating_count })
  const [saved, setSaved] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const value = saved ?? mine.data ?? null

  async function rate(rating: number) {
    setBusy(true)
    setError(null)
    try {
      await rateProject(project.id, rating)
      setSaved(rating)
      setSummary(await fetchRatingSummary(project.id))
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="rating-title">
      <h2 id="rating-title">{t('resident.projects.rateTitle')}</h2>
      <RatingSummary average={summary.average} count={summary.total} />
      {!open ? (
        <p className="muted">{t('resident.projects.ratingNotStarted')}</p>
      ) : verification !== 'approved' ? (
        <p className="muted">
          {t('resident.projects.ratingVerify')} <Link to="/app/verify">{t('resident.gate.verifyLink')}</Link>
        </p>
      ) : (
        <>
          <p className="muted small">{t('resident.projects.rateIntro')}</p>
          {!mine.loading && (
            <StarRating key={mine.data ?? 'none'} value={value} busy={busy} onRate={(r) => void rate(r)} />
          )}
          {saved !== null && !busy && !error && (
            <p className="alert alert--success small" role="status">
              {t('resident.projects.ratingSaved')}
            </p>
          )}
          {(error || mine.error) && (
            <p className="alert alert--error small" role="alert">
              {error ?? mine.error}
            </p>
          )}
        </>
      )}
    </section>
  )
}
