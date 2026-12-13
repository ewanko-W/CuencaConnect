import { ExternalLink, Eye, Siren } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { barangayText } from '../../lib/admin/critical'
import { formatDateTime, formatRelative } from '../../lib/format'
import { useCriticalAlerts } from './CriticalAlertsContext'

const SHOWN = 3

/**
 * Persistent banner on every admin page while critical reports are unseen
 * by this admin. Only the category, barangay, and time are shown. It stays
 * until each report is marked as seen or opened.
 */
export function CriticalBanner() {
  const { t } = useTranslation()
  const { items, acknowledge, open, failed } = useCriticalAlerts()
  if (items.length === 0) {
    return failed ? (
      <p className="alert alert--error small" role="alert">
        {t('admin.critical.ackFailed')}
      </p>
    ) : null
  }
  const more = items.length - SHOWN

  return (
    <section className="critical-banner" role="alert" aria-labelledby="critical-banner-title">
      <div className="critical-banner__head">
        <Siren size={22} aria-hidden="true" className="critical-banner__icon" />
        <h2 id="critical-banner-title">{t('admin.critical.heading', { count: items.length })}</h2>
      </div>
      <p className="small">{t('admin.critical.hint')}</p>
      <ul className="critical-banner__list">
        {items.slice(0, SHOWN).map((item) => {
          const labelId = `critical-item-${item.id}`
          const category = t(`categories.${item.main_category ?? 'other_emergency'}`)
          const barangay = barangayText(item.barangay_name)
          return (
            <li key={item.id} className="critical-banner__item">
              <p id={labelId} className="critical-banner__text">
                <strong>{barangay ? `${category}, ${barangay}` : category}</strong>{' '}
                <time dateTime={item.created_at} title={formatDateTime(item.created_at)} className="small">
                  {formatRelative(item.created_at)}
                </time>
              </p>
              <div className="critical-banner__actions">
                <button
                  type="button"
                  className="button button--small button--danger with-icon"
                  aria-describedby={labelId}
                  onClick={() => open(item.id)}
                >
                  <ExternalLink size={16} aria-hidden="true" />
                  {t('admin.critical.openReport')}
                </button>
                <button
                  type="button"
                  className="button button--small with-icon"
                  aria-describedby={labelId}
                  onClick={() => acknowledge(item.id)}
                >
                  <Eye size={16} aria-hidden="true" />
                  {t('admin.critical.markSeen')}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
      {more > 0 && (
        <p className="critical-banner__more small">
          <span>{t('admin.critical.more', { count: more })}</span>{' '}
          <Link to="/admin/command" className="button button--small">
            {t('admin.critical.viewAll')}
          </Link>
        </p>
      )}
      {failed && <p className="small critical-banner__error">{t('admin.critical.ackFailed')}</p>}
    </section>
  )
}
