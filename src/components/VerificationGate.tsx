import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth/AuthContext'

/**
 * Shows children only to ID-verified residents. UX only: submit_report,
 * nearby_reports, and the report_votes RLS policies enforce the same rule.
 */
export function VerificationGate({ feature, children }: { feature: 'reporting' | 'map' | 'polls' | 'suggestions'; children: ReactNode }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const status = profile?.verification_status ?? 'unverified'
  if (status === 'approved') return <>{children}</>

  return (
    <section className="card gate" aria-labelledby="gate-title">
      <h2 id="gate-title">{t(`resident.gate.title.${feature}`)}</h2>
      <p>{t(`resident.gate.${status}`)}</p>
      <p>
        <Link to="/app/verify" className="button button--primary">
          {t(status === 'pending' ? 'resident.gate.statusLink' : 'resident.gate.verifyLink')}
        </Link>
      </p>
      <p className="muted">
        <Trans
          i18nKey="resident.gate.stillAvailable"
          components={{ alertsLink: <Link to="/app/alerts" />, directoryLink: <Link to="/app/directory" /> }}
        />
      </p>
    </section>
  )
}
