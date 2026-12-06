import { Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { fetchOffices, telHref } from '../../lib/directory/api'
import { useAsyncData } from '../../lib/useAsyncData'

/**
 * One-tap calls to 911 and the active emergency offices (MDRRMO, BFP, PNP:
 * offices.handles_type = 'emergency'), from the office directory. If the
 * offices cannot be loaded (for example, offline), 911 and the link to the
 * hotline list remain.
 */
export function EmergencyHotlines() {
  const { t } = useTranslation()
  const { data, error } = useAsyncData(fetchOffices, [])
  const offices = (data ?? []).filter((o) => o.handles_type === 'emergency' && o.hotline)

  return (
    <div className="stack hotline-list">
      <ul className="list">
        <li>
          <a
            className="card hotline hotline--emergency"
            href="tel:911"
            aria-label={t('resident.report.hotlines.call', { name: t('resident.report.hotlines.national'), number: '911' })}
          >
            <strong>{t('resident.report.hotlines.national')}</strong>
            <span className="hotline__number with-icon">
              <Phone size={20} aria-hidden="true" />
              911
            </span>
          </a>
        </li>
        {offices.map((office) => (
          <li key={office.id}>
            <a
              className="card hotline"
              href={telHref(office.hotline ?? '')}
              aria-label={t('resident.report.hotlines.call', { name: office.name, number: office.hotline })}
            >
              <span>
                <strong>{office.code}</strong>
                <span className="muted small"> · {office.name}</span>
              </span>
              <span className="hotline__number with-icon">
                <Phone size={20} aria-hidden="true" />
                {office.hotline}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {error && <p className="muted small">{t('resident.report.hotlines.unavailable')}</p>}
      <Link to="/app/directory" className="with-icon small">
        <Phone size={16} aria-hidden="true" />
        {t('resident.report.hotlines.allHotlines')}
      </Link>
    </div>
  )
}
