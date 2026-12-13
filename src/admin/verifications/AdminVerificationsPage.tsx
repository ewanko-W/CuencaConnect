import { ListChecks, TriangleAlert } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { formatDateTime } from '../../lib/format'
import { fetchPendingVerifications, fetchPurgeOverdue, subscribeToVerificationChanges } from '../../lib/verification/adminApi'
import { useAsyncData } from '../../lib/useAsyncData'

/** Set by the review page after a decision: shown once at the top of the list. */
export interface VerificationListState {
  decided?: 'approved' | 'rejected'
  name?: string
}

/**
 * /admin/verifications: pending ID verifications, oldest first, from
 * pending_verifications() (name, barangay, ID type, and time only; never
 * image paths). Updates live when a resident submits.
 */
export function AdminVerificationsPage() {
  const { t } = useTranslation()
  const location = useLocation()
  const decided = (location.state as VerificationListState | null) ?? null
  const pending = useAsyncData(fetchPendingVerifications, [])
  const overdue = useAsyncData(fetchPurgeOverdue, [])
  const { reload } = pending

  useEffect(() => subscribeToVerificationChanges(reload), [reload])

  const rows = pending.data ?? []
  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.verifications.title')}</h1>
        <p className="muted">{t('admin.verifications.intro')}</p>
      </header>
      {decided?.decided && (
        <p className="alert alert--success" role="status">
          {t(`admin.verifications.decided.${decided.decided}`, { name: decided.name ?? '' })}
        </p>
      )}
      {(overdue.data ?? 0) > 0 && (
        <p className="alert alert--warning with-icon" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <span>{t('admin.verifications.purgeOverdue', { count: overdue.data ?? 0 })}</span>
        </p>
      )}
      <p>
        <Link to="/admin/verifications/id-types" className="with-icon">
          <ListChecks size={18} aria-hidden="true" />
          <span>{t('admin.verifications.manageTypes')}</span>
        </Link>
      </p>
      {pending.error && (
        <p className="alert alert--error" role="alert">
          {pending.error}
        </p>
      )}
      {pending.loading && !pending.data && <p role="status">{t('admin.verifications.loading')}</p>}
      {pending.data && rows.length === 0 && <p className="muted">{t('admin.verifications.none')}</p>}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="data-table" aria-label={t('admin.verifications.tableLabel')}>
            <thead>
              <tr>
                <th scope="col">{t('admin.verifications.resident')}</th>
                <th scope="col">{t('admin.verifications.barangay')}</th>
                <th scope="col">{t('admin.verifications.idType')}</th>
                <th scope="col">{t('admin.verifications.submitted')}</th>
                <th scope="col">
                  <span className="visually-hidden">{t('admin.verifications.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id}>
                  <td>{v.display_name}</td>
                  <td>{v.barangay_name ?? <span className="muted">{t('admin.verifications.noBarangay')}</span>}</td>
                  <td>
                    {v.id_type_name}
                    {v.has_back && <span className="muted small"> {t('admin.verifications.withBack')}</span>}
                  </td>
                  <td className="small">{formatDateTime(v.submitted_at)}</td>
                  <td>
                    <Link
                      to={`/admin/verifications/${v.id}`}
                      className="button button--small"
                      aria-label={t('admin.verifications.openLabel', { name: v.display_name })}
                    >
                      {t('admin.verifications.open')}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
