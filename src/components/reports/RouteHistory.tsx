import { useTranslation } from 'react-i18next'
import type { RouteHistoryEntry } from '../../lib/admin/types'
import { formatDateTime } from '../../lib/format'
import type { ReportType, RouteStatus } from '../../lib/reports/types'

/**
 * What happened to a report's routing, with who, when, and why. Admins see
 * every row; an office sees only its own office's rows (RLS).
 */
export function RouteHistory({
  entries,
  title,
  empty,
}: {
  entries: RouteHistoryEntry[]
  /** Defaults to "Routing history". */
  title?: string
  empty?: string
}) {
  const { t } = useTranslation()
  const routeLabel = (status: string | null) => (status ? t(`routeStatus.${status as RouteStatus}`) : '')
  // A reclassification stores the old and new report type in from_status and to_status.
  const typeLabel = (type: string | null) => (type ? t(`reportTypes.${type as ReportType}`) : '')
  return (
    <section className="card" aria-labelledby="history-title">
      <h2 id="history-title">{title ?? t('admin.history.title')}</h2>
      {entries.length === 0 ? (
        <p className="muted small">{empty ?? t('admin.history.empty')}</p>
      ) : (
        <ol className="routing-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>
                {t(`admin.history.event.${entry.event}`, {
                  office: entry.office?.name ?? '',
                  from: entry.event === 'reclassified' ? typeLabel(entry.from_status) : routeLabel(entry.from_status),
                  to: entry.event === 'reclassified' ? typeLabel(entry.to_status) : routeLabel(entry.to_status),
                })}
              </strong>
              <span className="muted small">
                {' '}
                · {formatDateTime(entry.created_at)}
                {entry.actor && ` · ${t('admin.history.by', { name: entry.actor.display_name })}`}
              </span>
              {entry.note && <p className="small">{entry.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
