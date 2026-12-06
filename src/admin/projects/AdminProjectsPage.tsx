import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ProgressBar } from '../../components/civic/ProgressBar'
import { ProjectStatusBadge } from '../../components/civic/ProjectStatusBadge'
import { fetchProjects } from '../../lib/civic/projects'
import { PROJECT_STATUSES, type ProjectStatus } from '../../lib/civic/types'
import { formatDateTime, formatPeso } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

type Publication = 'all' | 'published' | 'draft'

/** Every project (admins see drafts too), filtered by status and publication. */
export function AdminProjectsPage() {
  const { t } = useTranslation()
  const projects = useAsyncData(fetchProjects, [])
  const [status, setStatus] = useState<ProjectStatus | 'all'>('all')
  const [publication, setPublication] = useState<Publication>('all')
  const shown = (projects.data ?? []).filter(
    (p) =>
      (status === 'all' || p.status === status) &&
      (publication === 'all' || (publication === 'published') === p.is_published),
  )

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.projects.title')}</h1>
        <p className="muted">{t('admin.projects.intro')}</p>
      </header>
      <div className="button-row">
        <Link to="/admin/projects/new" className="button button--primary with-icon">
          <Plus size={18} aria-hidden="true" />
          {t('admin.projects.newProject')}
        </Link>
      </div>
      <div className="filter-bar">
        <label className="field">
          <span>{t('admin.projects.status')}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as ProjectStatus | 'all')}>
            <option value="all">{t('admin.projects.all')}</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`projectStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented-toggle" role="group" aria-label={t('admin.projects.publicationFilter')}>
          {(['all', 'published', 'draft'] as const).map((p) => (
            <button key={p} type="button" aria-pressed={publication === p} onClick={() => setPublication(p)}>
              {t(`admin.projects.publication.${p}`)}
            </button>
          ))}
        </div>
      </div>
      {projects.error && (
        <p className="alert alert--error" role="alert">
          {projects.error}
        </p>
      )}
      {projects.data && shown.length === 0 && <p className="muted">{t('admin.projects.none')}</p>}
      <ul className="list" aria-label={t('admin.projects.listLabel')}>
        {shown.map((p) => (
          <li key={p.id} className="card list__item">
            <span className="stack-tight">
              <span className="badge-row">
                <ProjectStatusBadge status={p.status} />
                {!p.is_published && <span className="badge badge--status-draft">{t('admin.projects.publication.draft')}</span>}
              </span>
              <strong>{p.name}</strong>
              <span className="muted small">
                {p.office_name} · {p.barangay_name ?? t('resident.projects.municipalWide')}
                {p.budget !== null && <> · {formatPeso(p.budget)}</>}
              </span>
              <ProgressBar percent={p.percent_complete} />
              <span className="muted small">{t('admin.projects.updated', { date: formatDateTime(p.updated_at) })}</span>
            </span>
            <Link
              to={`/admin/projects/${p.id}`}
              className="button button--small with-icon"
              aria-label={t('admin.projects.editLabel', { name: p.name })}
            >
              <Pencil size={16} aria-hidden="true" />
              {t('admin.projects.edit')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
