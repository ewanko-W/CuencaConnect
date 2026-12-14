import { Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EMERGENCY_CONTACTS } from '../../lib/directory/emergencyContacts'
import { telHref } from '../../lib/directory/api'

/**
 * The Hotlines page: exactly the four official Cuenca, Batangas emergency
 * contacts (BFP, PNP, LDRRMO, Medicare), each number a one-tap tel: link.
 * The list is fixed in the app, so it also works offline.
 */
export function DirectoryPage() {
  const { t } = useTranslation()

  return (
    <section className="stack">
      <h1>{t('resident.directory.title')}</h1>
      <p className="muted">{t('resident.directory.intro')}</p>

      <ul className="list" aria-label={t('resident.directory.listLabel')}>
        {EMERGENCY_CONTACTS.map((contact) => (
          <li key={contact.id} className="card emergency-contact">
            <div>
              <strong>{contact.code}</strong>
              <span className="muted small"> · {t(`resident.directory.roles.${contact.role}`)}</span>
              <p className="muted small">{contact.name}</p>
            </div>
            <div className="emergency-contact__numbers">
              {contact.numbers.map((number) => (
                <a
                  key={number}
                  className="button button--primary"
                  href={telHref(number)}
                  aria-label={t('resident.directory.callNumber', { name: contact.code, number })}
                >
                  <Phone size={18} aria-hidden="true" />
                  {number}
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <p className="muted small">{t('resident.directory.sourceNote')}</p>
    </section>
  )
}
