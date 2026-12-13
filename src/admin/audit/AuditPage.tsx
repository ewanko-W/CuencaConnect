import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { fetchAuditEntries } from '../../lib/admin/api'
import { summarize } from '../../lib/admin/auditSummary'
import { formatDateTime } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

const ACTION_FILTERS = [
  { value: '', key: 'all' },
  { value: 'report.', key: 'report' },
  { value: 'alerts.', key: 'alerts' },
  { value: 'keywords.', key: 'keywords' },
  { value: 'offices.', key: 'offices' },
  { value: 'id_verification.', key: 'idVerification' },
  { value: 'accepted_id_types.', key: 'idTypes' },
  { value: 'directory_contacts.', key: 'directoryContacts' },
] as const

export function AuditPage() {
  const { t } = useTranslation()
  const [action, setAction] = useState('')
  const entries = useAsyncData(() => fetchAuditEntries(action), [action])

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.audit.title')}</h1>
        <p className="muted">{t('admin.audit.intro')}</p>
      </header>
      <label className="field field--inline">
        <span>{t('admin.audit.show')}</span>
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTION_FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {t(`admin.audit.filters.${f.key}`)}
            </option>
          ))}
        </select>
      </label>
      {entries.error && <p className="alert alert--error">{entries.error}</p>}
      <div className="table-wrap">
        <table className="data-table" aria-label={t('admin.audit.tableLabel')}>
          <thead>
            <tr>
              <th scope="col">{t('admin.audit.when')}</th>
              <th scope="col">{t('admin.audit.who')}</th>
              <th scope="col">{t('admin.audit.action')}</th>
              <th scope="col">{t('admin.audit.details')}</th>
            </tr>
          </thead>
          <tbody>
            {(entries.data ?? []).map((e) => (
              <tr key={e.id}>
                <td className="small nowrap">{formatDateTime(e.created_at)}</td>
                <td>{e.actor_name ?? <span className="muted">{t('common.system')}</span>}</td>
                <td>
                  <code>{e.action}</code>
                </td>
                <td className="small">{summarize(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
