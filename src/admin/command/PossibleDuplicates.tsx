import { ExternalLink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { fetchPossibleDuplicates } from '../../lib/admin/api'
import { formatDateTime, formatRelative } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

/**
 * Possible duplicates of a report: other reports with a shared category,
 * within the similarity radius and time window set on the Keywords page,
 * of any status. Shown next to the review actions (Mark as Duplicate).
 */
export function PossibleDuplicates({ reportId }: { reportId: string }) {
  const { t } = useTranslation()
  const duplicates = useAsyncData(() => fetchPossibleDuplicates(reportId), [reportId])

  return (
    <section className="card stack" aria-labelledby="duplicates-title">
      <h2 id="duplicates-title">{t('admin.duplicates.title')}</h2>
      <p className="muted small">{t('admin.duplicates.hint')}</p>
      {duplicates.loading && !duplicates.data && <p className="muted small">{t('common.loading')}</p>}
      {duplicates.error && (
        <p className="alert alert--error small" role="alert">
          {duplicates.error}
        </p>
      )}
      {duplicates.data && duplicates.data.length === 0 && <p className="muted small">{t('admin.duplicates.none')}</p>}
      {duplicates.data && duplicates.data.length > 0 && (
        <ul className="duplicate-list">
          {duplicates.data.map((d) => (
            <li key={d.id} className="duplicate-list__item">
              <div className="badge-row">
                <CategoryList categories={d.categories} />
                <StatusBadge status={d.status} />
                {d.is_critical && <span className="badge badge--sev-critical">{t('admin.duplicates.critical')}</span>}
              </div>
              <p className="duplicate-list__description">{d.description}</p>
              <p className="muted small">
                {t('admin.duplicates.distance', { meters: d.distance_m })}
                {d.barangay_name && ` · ${d.barangay_name}`}
                {' · '}
                <time dateTime={d.created_at} title={formatDateTime(d.created_at)}>
                  {formatRelative(d.created_at)}
                </time>
              </p>
              <Link to={`/admin/command/${d.id}`} className="button button--small with-icon">
                <ExternalLink size={16} aria-hidden="true" />
                {t('admin.duplicates.open')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
