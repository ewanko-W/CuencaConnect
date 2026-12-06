import { Radio, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAlerts } from '../../lib/alerts/AlertsContext'
import { alertText, isAlertForBarangays, type Alert } from '../../lib/alerts/types'
import { formatDateTime } from '../../lib/format'
import { offlineLoadMessage } from '../../lib/network'
import { useOnlineStatus } from '../../pwa/useOnlineStatus'

/** One alert in the reader's language (English when there is no Filipino text). */
export function AlertCard({ alert }: { alert: Alert }) {
  const { t, i18n } = useTranslation()
  const { myBarangayIds } = useAlerts()
  const text = alertText(alert, i18n.resolvedLanguage ?? 'en')
  const audience =
    alert.scope === 'municipality'
      ? t('resident.alerts.forCuenca')
      : isAlertForBarangays(alert, myBarangayIds)
        ? t('resident.alerts.forBarangay')
        : t('resident.alerts.forOther')
  return (
    <article className={`card alert-card alert-card--${alert.level}`} aria-labelledby={`alert-${alert.id}`}>
      <p className={`badge badge--${alert.level}`}>{t(`alertLevel.${alert.level}`)}</p>
      <h2 id={`alert-${alert.id}`} lang={text.lang}>
        {text.title}
      </h2>
      <p lang={text.lang}>{text.body}</p>
      <p className="muted small">
        {audience} · {formatDateTime(alert.starts_at)}
        {alert.expires_at && ` · ${t('resident.alerts.until', { date: formatDateTime(alert.expires_at) })}`}
      </p>
    </article>
  )
}

export function AlertsPage() {
  const { t } = useTranslation()
  const { alerts: mine, allAlerts, myBarangayIds, loading, error, live, reload } = useAlerts()
  const online = useOnlineStatus()
  const [showAll, setShowAll] = useState(false)
  // "All of Cuenca" still lists the user's own and followed barangays first.
  const alerts = showAll
    ? [...allAlerts].sort(
        (a, b) => Number(isAlertForBarangays(b, myBarangayIds)) - Number(isAlertForBarangays(a, myBarangayIds)),
      )
    : mine

  return (
    <section className="stack">
      <header className="report-header">
        <h1>{t('resident.alerts.title')}</h1>
        <span className={`live-indicator with-icon${live && online ? ' live-indicator--on' : ''}`} role="status">
          {!online ? <WifiOff size={16} aria-hidden="true" /> : <Radio size={16} aria-hidden="true" />}
          {!online ? t('resident.alerts.offline') : live ? t('resident.alerts.live') : t('resident.alerts.connecting')}
        </span>
      </header>

      <div className="segmented-toggle" role="group" aria-label={t('resident.alerts.scopeLabel')}>
        <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
          {t('resident.alerts.mine')}
        </button>
        <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>
          {t('resident.alerts.all')}
        </button>
      </div>

      {!online && alerts.length === 0 && <p className="card">{offlineLoadMessage()}</p>}
      {!online && alerts.length > 0 && (
        <p className="muted small">{t('resident.alerts.offlineCached')}</p>
      )}
      {online && loading && alerts.length === 0 && <p role="status">{t('resident.alerts.loading')}</p>}
      {online && error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!loading && !error && alerts.length === 0 && (
        <p className="card">{t('resident.alerts.none')}</p>
      )}

      <div className="stack" aria-live="polite">
        {alerts.map((alert) => (
          <AlertCard key={alert.id} alert={alert} />
        ))}
      </div>
    </section>
  )
}
