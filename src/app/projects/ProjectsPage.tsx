import { HardHat, List, Map as MapIcon, Star } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { Marker } from 'react-leaflet'
import { ProgressBar } from '../../components/civic/ProgressBar'
import { ProjectStatusBadge } from '../../components/civic/ProjectStatusBadge'
import { BaseMap } from '../../components/map/BaseMap'
import { projectPinIcon } from '../../components/map/pinIcon'
import { fetchBarangays } from '../../lib/auth/api'
import { fetchProjects, filterProjects, type ProjectFilters } from '../../lib/civic/projects'
import { PROJECT_STATUSES, type ProjectStatus, type ProjectSummary } from '../../lib/civic/types'
import { formatPeso } from '../../lib/format'
import { CUENCA_CENTER } from '../../lib/geo/cuenca'
import { useAsyncData } from '../../lib/useAsyncData'

type View = 'list' | 'map'

function readFilters(params: URLSearchParams): ProjectFilters {
  const status = params.get('status')
  const barangay = params.get('barangay')
  const barangayId = Number(barangay)
  return {
    status: PROJECT_STATUSES.includes(status as ProjectStatus) ? (status as ProjectStatus) : 'all',
    barangay: barangay === 'municipal' ? 'municipal' : Number.isInteger(barangayId) && barangayId > 0 ? barangayId : 'all',
    followingOnly: params.get('following') === '1',
  }
}

/** Average rating and count, or "No ratings yet". */
export function RatingSummary({ average, count }: { average: number | null; count: number }) {
  const { t } = useTranslation()
  if (count === 0 || average === null) return <span className="muted small">{t('resident.projects.noRatings')}</span>
  return (
    <span className="with-icon small rating-summary">
      <Star size={14} aria-hidden="true" />
      {t('resident.projects.ratingSummary', { average: Number(average).toFixed(1), count })}
    </span>
  )
}

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const { t } = useTranslation()
  return (
    <li>
      <Link to={`/app/projects/${project.id}`} className="card list__item--link project-card">
        <span className="badge-row">
          <ProjectStatusBadge status={project.status} />
          {project.is_following && <span className="badge badge--following">{t('resident.projects.following')}</span>}
        </span>
        <strong className="project-card__title">{project.name}</strong>
        <span className="muted small">
          {project.office_name} · {project.barangay_name ?? t('resident.projects.municipalWide')}
        </span>
        <ProgressBar percent={project.percent_complete} />
        <span className="project-card__meta small">
          {project.budget !== null && <span>{t('resident.projects.budgetShort', { amount: formatPeso(project.budget) })}</span>}
          <RatingSummary average={project.rating_average} count={project.rating_count} />
        </span>
      </Link>
    </li>
  )
}

/**
 * Project Transparency Board: published municipal projects (RLS decides),
 * as a list or on the map, filtered by status, barangay, and follows.
 */
export function ProjectsPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const view: View = params.get('view') === 'map' ? 'map' : 'list'
  const filters = readFilters(params)
  const projects = useAsyncData(fetchProjects, [])
  const barangays = useAsyncData(fetchBarangays, [])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const shown = filterProjects(projects.data ?? [], filters)
  const selected = shown.find((p) => p.id === selectedId) ?? null

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <section className="stack">
      <header className="stack-tight">
        <h1 className="with-icon">
          <HardHat size={26} aria-hidden="true" />
          {t('resident.projects.title')}
        </h1>
        <p className="muted small">{t('resident.projects.intro')}</p>
      </header>

      <div className="segmented-toggle" role="group" aria-label={t('resident.projects.viewLabel')}>
        <button type="button" className="with-icon" aria-pressed={view === 'list'} onClick={() => setParam('view', null)}>
          <List size={16} aria-hidden="true" />
          {t('resident.projects.list')}
        </button>
        <button type="button" className="with-icon" aria-pressed={view === 'map'} onClick={() => setParam('view', 'map')}>
          <MapIcon size={16} aria-hidden="true" />
          {t('resident.projects.map')}
        </button>
      </div>

      <div className="filter-bar">
        <label className="field">
          <span>{t('resident.projects.statusLabel')}</span>
          <select value={filters.status} onChange={(e) => setParam('status', e.target.value === 'all' ? null : e.target.value)}>
            <option value="all">{t('resident.projects.allStatuses')}</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`projectStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('resident.projects.barangayLabel')}</span>
          <select
            value={String(filters.barangay)}
            onChange={(e) => setParam('barangay', e.target.value === 'all' ? null : e.target.value)}
          >
            <option value="all">{t('resident.projects.allBarangays')}</option>
            <option value="municipal">{t('resident.projects.municipalWide')}</option>
            {(barangays.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={filters.followingOnly}
            onChange={(e) => setParam('following', e.target.checked ? '1' : null)}
          />
          <span>{t('resident.projects.followingOnly')}</span>
        </label>
      </div>

      {projects.loading && !projects.data && <p role="status">{t('resident.projects.loading')}</p>}
      {projects.error && (
        <div className="alert alert--error" role="alert">
          <p>{projects.error}</p>
          <button type="button" className="button button--small" onClick={projects.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {projects.data && shown.length === 0 && <p className="card muted">{t('resident.projects.none')}</p>}

      {view === 'list' && shown.length > 0 && (
        <ul className="list" aria-label={t('resident.projects.listLabel')}>
          {shown.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </ul>
      )}

      {view === 'map' && (
        <>
          <p className="muted small">{t('resident.projects.mapHint')}</p>
          <BaseMap center={CUENCA_CENTER} zoom={13} label={t('resident.projects.mapLabel')} className="map map--nearby">
            {shown.map((p) => (
              <Marker
                key={p.id}
                position={[p.lat, p.lng]}
                icon={projectPinIcon(p.status)}
                title={t('resident.projects.pinTitle', { name: p.name, status: t(`projectStatus.${p.status}`) })}
                eventHandlers={{ click: () => setSelectedId(p.id) }}
              />
            ))}
          </BaseMap>
          {selected && (
            <ul className="list" aria-label={t('resident.projects.selectedLabel')}>
              <ProjectCard project={selected} />
            </ul>
          )}
        </>
      )}

      <p className="muted small">{t('resident.projects.sampleNote')}</p>
    </section>
  )
}
