import { useTranslation } from 'react-i18next'
import { Bell, ClipboardList, House, Map as MapIcon, Phone, CirclePlus, User } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAlerts } from '../lib/alerts/AlertsContext'
import { AlertsProvider } from '../lib/alerts/AlertsProvider'
import { CONSENT_VERSION } from '../lib/auth/api'
import { useAuth } from '../lib/auth/AuthContext'
import { useVerificationUpdates } from '../lib/verification/VerificationUpdatesContext'
import { useOutbox } from '../lib/reports/OutboxContext'
import { OutboxProvider } from '../lib/reports/OutboxProvider'
import { useReportUpdates } from '../lib/reports/ReportUpdatesContext'
import { ReportUpdatesProvider } from '../lib/reports/ReportUpdatesProvider'
import { VerificationUpdatesProvider } from '../lib/verification/VerificationUpdatesProvider'
import { useTimingSync } from '../lib/timing/hooks'
import { OfflineBanner } from '../pwa/OfflineBanner'
import { ConsentUpdatePage } from './ConsentUpdatePage'
import { isHomeSection } from './homeSection'
import { BrandLogo } from '../components/brand/BrandLogo'

function HomeTab({ label }: { label: string }) {
  const { pathname } = useLocation()
  const active = isHomeSection(pathname)
  return (
    <Link to="/app" className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>
      <House size={22} aria-hidden="true" />
      <span className="bottom-nav__label">{label}</span>
    </Link>
  )
}

/**
 * The Report tab opens the Emergency form (the fastest path in an
 * emergency) and stays highlighted on both report forms.
 */
function ReportTab({ label }: { label: string }) {
  const { pathname } = useLocation()
  const active = pathname.startsWith('/app/report/')
  return (
    <Link
      to="/app/report/emergency"
      className={active ? 'active' : undefined}
      aria-current={active ? 'page' : undefined}
    >
      <CirclePlus size={22} aria-hidden="true" />
      <span className="bottom-nav__label">{label}</span>
    </Link>
  )
}

/** Mobile-first resident shell: top bar plus bottom navigation. */
export function AppLayout() {
  const { session } = useAuth()
  return (
    <OutboxProvider userId={session?.user.id ?? 'anonymous'}>
      <AlertsProvider>
        <ReportUpdatesProvider userId={session?.user.id ?? null}>
          <VerificationUpdatesProvider>
            <AppShell />
          </VerificationUpdatesProvider>
        </ReportUpdatesProvider>
      </AlertsProvider>
    </OutboxProvider>
  )
}

function AppShell() {
  const { t } = useTranslation()
  const { alerts } = useAlerts()
  const { drafts } = useOutbox()
  const { unreadCount } = useReportUpdates()
  const { hasUnread: verificationUpdate } = useVerificationUpdates()
  const { profile, session } = useAuth()
  useTimingSync(Boolean(session)) // test timing log; does nothing while it is off
  const urgent = alerts.filter((a) => a.level !== 'advisory').length
  // Residents who accepted an older privacy notice must accept the current one first.
  const needsConsent = profile?.role === 'resident' && profile.consent_version !== CONSENT_VERSION

  return (
    <div className="layout layout--app">
      <header className="topbar">
        <Link to="/app" className="brand topbar__brand">
          <BrandLogo size={30} tone="light" />
          CuencaConnect
        </Link>
        <nav className="topbar__actions" aria-label={t('resident.nav.quickLinks')}>
          <NavLink
            to="/app/directory"
            className="topbar__icon"
            aria-label={t('resident.nav.hotlines')}
            title={t('resident.nav.hotlines')}
          >
            <Phone size={22} aria-hidden="true" />
          </NavLink>
          <NavLink
            to="/app/profile"
            className="topbar__icon"
            aria-label={verificationUpdate ? t('resident.nav.profileWithUpdate') : t('resident.nav.profile')}
            title={t('resident.nav.profile')}
          >
            <User size={22} aria-hidden="true" />
            {verificationUpdate && <span className="topbar__dot" aria-hidden="true" />}
          </NavLink>
        </nav>
      </header>
      <OfflineBanner context="resident" />
      <main className="content">{needsConsent ? <ConsentUpdatePage /> : <Outlet />}</main>
      {!needsConsent && (
        <nav className="bottom-nav" aria-label={t('resident.nav.label')}>
          <HomeTab label={t('resident.nav.home')} />
          <ReportTab label={t('resident.nav.report')} />
          <NavLink to="/app/reports">
            <ClipboardList size={22} aria-hidden="true" />
            <span className="bottom-nav__label">{t('resident.nav.myReports')}</span>
            {drafts.length > 0 && (
              <span className="nav-badge" aria-label={t('resident.nav.unsent', { count: drafts.length })}>
                {drafts.length}
              </span>
            )}
            {unreadCount > 0 && (
              <span
                className="nav-badge nav-badge--updates"
                aria-label={t('resident.nav.updates', { count: unreadCount })}
              >
                {unreadCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/app/map">
            <MapIcon size={22} aria-hidden="true" />
            <span className="bottom-nav__label">{t('resident.nav.map')}</span>
          </NavLink>
          <NavLink to="/app/alerts">
            <Bell size={22} aria-hidden="true" />
            <span className="bottom-nav__label">{t('resident.nav.alerts')}</span>
            {urgent > 0 && (
              <span className="nav-badge nav-badge--urgent" aria-label={t('resident.nav.urgent', { count: urgent })}>
                {urgent}
              </span>
            )}
          </NavLink>
        </nav>
      )}
    </div>
  )
}
