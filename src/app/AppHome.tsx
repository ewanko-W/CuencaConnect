import { useTranslation } from 'react-i18next'
import { CirclePlus, ClipboardList, Map as MapIcon, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAlerts } from '../lib/alerts/AlertsContext'
import { useAuth } from '../lib/auth/AuthContext'
import { useOutbox } from '../lib/reports/OutboxContext'
import { InstallPrompt } from '../pwa/InstallPrompt'
import { AlertCard } from './alerts/AlertsPage'

export function AppHome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { alerts } = useAlerts()
  const { drafts } = useOutbox()
  const topAlert = alerts[0]

  return (
    <section className="stack">
      <h1>{t('resident.home.greeting', { name: profile?.display_name ?? '' })}</h1>

      {topAlert && (
        <>
          <AlertCard alert={topAlert} />
          {alerts.length > 1 && <Link to="/app/alerts">{t('resident.home.seeAllAlerts', { count: alerts.length })}</Link>}
        </>
      )}

      {drafts.length > 0 && (
        <p className="alert alert--warning">
          {t('resident.home.waitingToSend', { count: drafts.length })}{' '}
          <Link to="/app/reports">{t('resident.home.review')}</Link>
        </p>
      )}

      <div className="quick-actions">
        <Link to="/app/report" className="quick-action quick-action--primary">
          <CirclePlus size={28} aria-hidden="true" /> {t('resident.home.reportIncident')}
        </Link>
        <Link to="/app/map" className="quick-action">
          <MapIcon size={28} aria-hidden="true" /> {t('resident.home.nearbyIncidents')}
        </Link>
        <Link to="/app/reports" className="quick-action">
          <ClipboardList size={28} aria-hidden="true" /> {t('resident.home.myReports')}
        </Link>
        <Link to="/app/directory" className="quick-action">
          <Phone size={28} aria-hidden="true" /> {t('resident.home.hotlines')}
        </Link>
      </div>

      {profile && (
        <div className={`card status-card status-card--${profile.verification_status}`}>
          <h2>{t('resident.home.accountStatus')}</h2>
          <p>{t(`resident.home.verification.${profile.verification_status}`)}</p>
        </div>
      )}
      <InstallPrompt />
    </section>
  )
}
