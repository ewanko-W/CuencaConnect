import { Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { telHref } from '../../lib/directory/api'
import { EMERGENCY_CONTACTS } from '../../lib/directory/emergencyContacts'

/**
 * One-tap calls to 911 and the official Cuenca, Batangas emergency contacts
 * (BFP, PNP, MDRRMO, Medicare; the first number of each). The list is fixed
 * in the app, so it also works offline.
 */
export function EmergencyHotlines() {
  const { t } = useTranslation()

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
        {EMERGENCY_CONTACTS.map((contact) => {
          const number = contact.numbers[0]
          return (
            <li key={contact.id}>
              <a
                className="card hotline"
                href={telHref(number)}
                aria-label={t('resident.report.hotlines.call', { name: contact.name, number })}
              >
                <span>
                  <strong>{contact.code}</strong>
                  <span className="muted small"> · {t(`resident.directory.roles.${contact.role}`)}</span>
                </span>
                <span className="hotline__number with-icon">
                  <Phone size={20} aria-hidden="true" />
                  {number}
                </span>
              </a>
            </li>
          )
        })}
      </ul>
      <Link to="/app/directory" className="with-icon small">
        <Phone size={16} aria-hidden="true" />
        {t('resident.report.hotlines.allHotlines')}
      </Link>
    </div>
  )
}
