import { useTranslation } from 'react-i18next'
import { BookOpenText, ClipboardList, Construction, HardHat, Map as MapIcon, MessageSquareText, Newspaper, Phone, Siren, Vote } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAlerts } from '../lib/alerts/AlertsContext'
import { useAuth } from '../lib/auth/AuthContext'
import { useOutbox } from '../lib/reports/OutboxContext'
import { useVerificationUpdates } from '../lib/verification/VerificationUpdatesContext'
import { InstallPrompt } from '../pwa/InstallPrompt'
import { AlertCard } from './alerts/AlertsPage'
import { NewsFeed, type CategoryFilter } from './news/NewsFeed'
import { ParticipationCard } from './ParticipationCard'
import { WeatherCard } from './WeatherCard'

export function AppHome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { alerts } = useAlerts()
  const { drafts } = useOutbox()
  const { hasUnread: verificationUpdate } = useVerificationUpdates()
  const topAlert = alerts[0]
  const [newsCategory, setNewsCategory] = useState<CategoryFilter>('all')

  return (
    <section className="stack">
      {/* The weather card holds the greeting (h1) over the photo of Cuenca's hills. */}
      <WeatherCard name={profile?.display_name ?? ''} />

      {/* Then the two report types, side by side: Emergency (MDRRMO, BFP, PNP) and Community Issue (MHO, MEO, MENRO). */}
      <section aria-labelledby="report-choices-title">
        <h2 id="report-choices-title" className="visually-hidden">
          {t('resident.home.reportChoices')}
        </h2>
        <div className="report-choices">
          <Link to="/app/report/emergency" className="report-choice report-choice--emergency">
            <Siren size={32} aria-hidden="true" />
            <span className="report-choice__title">{t('resident.home.reportEmergency')}</span>
            <span className="report-choice__hint">{t('resident.home.reportEmergencyHint')}</span>
          </Link>
          <Link to="/app/report/issue" className="report-choice report-choice--issue">
            <Construction size={32} aria-hidden="true" />
            <span className="report-choice__title">{t('resident.home.reportIssue')}</span>
            <span className="report-choice__hint">{t('resident.home.reportIssueHint')}</span>
          </Link>
        </div>
      </section>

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

      <section className="stack" aria-labelledby="community-title">
        <h2 id="community-title">{t('resident.home.community')}</h2>
        <nav className="community-links" aria-label={t('resident.home.communityLinks')}>
          <Link to="/app/news" className="community-link">
            <Newspaper size={24} aria-hidden="true" />
            <span>{t('resident.home.newsLink')}</span>
          </Link>
          <Link to="/app/services" className="community-link">
            <BookOpenText size={24} aria-hidden="true" />
            <span>{t('resident.home.servicesLink')}</span>
          </Link>
          <Link to="/app/projects" className="community-link">
            <HardHat size={24} aria-hidden="true" />
            <span>{t('resident.home.projectsLink')}</span>
          </Link>
          <Link to="/app/polls" className="community-link">
            <Vote size={24} aria-hidden="true" />
            <span>{t('resident.home.pollsLink')}</span>
          </Link>
          <Link to="/app/suggestions" className="community-link">
            <MessageSquareText size={24} aria-hidden="true" />
            <span>{t('resident.home.suggestionsLink')}</span>
          </Link>
        </nav>
      </section>

      <section className="stack" aria-labelledby="latest-news-title">
        <h2 id="latest-news-title">{t('resident.home.latestNews')}</h2>
        <NewsFeed category={newsCategory} onCategoryChange={setNewsCategory} limit={5} />
        <Link to={newsCategory === 'all' ? '/app/news' : `/app/news?category=${newsCategory}`}>{t('resident.home.seeAllNews')}</Link>
      </section>

      {profile?.role === 'resident' && <ParticipationCard />}

      {profile && (
        <div className={`card status-card status-card--${profile.verification_status}`}>
          <h2>
            {t('resident.home.accountStatus')}
            {verificationUpdate && <span className="badge badge--new">{t('resident.home.verificationNew')}</span>}
          </h2>
          <p>{t(`resident.home.verification.${profile.verification_status}`)}</p>
          {profile.role === 'resident' && (
            <p>
              <Link to="/app/verify">
                {t(
                  profile.verification_status === 'unverified' || profile.verification_status === 'rejected'
                    ? 'resident.gate.verifyLink'
                    : 'resident.gate.statusLink',
                )}
              </Link>
            </p>
          )}
        </div>
      )}
      <InstallPrompt />
    </section>
  )
}
