import { Radio, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAlerts } from '../../lib/alerts/AlertsContext'
import type { Alert } from '../../lib/alerts/types'
import { formatDateTime } from '../../lib/format'
import { offlineLoadMessage } from '../../lib/network'
import { useOnlineStatus } from '../../pwa/useOnlineStatus'

export function AlertCard({ alert }: { alert: Alert }) {
  const { t } = useTranslation()
  return (
    <article className={`card alert-card alert-card--${alert.level}`} aria-labelledby={`alert-${alert.id}`}>
      <p className={`badge badge--${alert.level}`}>{t(`alertLevel.${alert.level}`)}</p>
      <h2 id={`alert-${alert.id}`}>{alert.title}</h2>
      <p>{alert.body}</p>
      <p className="muted small">
        {alert.scope === 'barangay' ? t('resident.alerts.forBarangay') : t('resident.alerts.forCuenca')} · {formatDateTime(alert.starts_at)}
        {alert.expires_at && ` · ${t('resident.alerts.until', { date: formatDateTime(alert.expires_at) })}`}
      </p>
    </article>
  )
}

export function AlertsPage() {
  const { t } = useTranslation()
  const { alerts, loading, error, live, reload } = useAlerts()
  const online = useOnlineStatus()

  return (
    <section className="stack">
      <header className="report-header">
        <h1>{t('resident.alerts.title')}</h1>
        <span className={`live-indicator with-icon${live && online ? ' live-indicator--on' : ''}`} role="status">
          {!online ? <WifiOff size={16} aria-hidden="true" /> : <Radio size={16} aria-hidden="true" />}
          {!online ? t('resident.alerts.offline') : live ? t('resident.alerts.live') : t('resident.alerts.connecting')}
        </span>
      </header>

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
