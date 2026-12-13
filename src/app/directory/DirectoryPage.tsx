import { BookOpenText, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { fetchDirectoryContacts, fetchOffices, telHref } from '../../lib/directory/api'
import { useAsyncData } from '../../lib/useAsyncData'

export function DirectoryPage() {
  const { t } = useTranslation()
  const { data, error, loading, reload } = useAsyncData(fetchOffices, [])
  // Other contacts load separately: if they fail, the offices and 911 still show.
  const contacts = useAsyncData(fetchDirectoryContacts, [])

  return (
    <section className="stack">
      <h1>{t('resident.directory.title')}</h1>

      <a className="card hotline hotline--emergency" href="tel:911">
        <span>
          <strong>{t('resident.directory.emergency')}</strong>
          <span className="muted small"> · {t('resident.directory.emergencyServices')}</span>
        </span>
        <span className="hotline__number with-icon">
          <Phone size={22} aria-hidden="true" />
          911
        </span>
      </a>

      {loading && !data && <p role="status">{t('resident.directory.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}

      {data && (
        <ul className="list" aria-label={t('resident.directory.listLabel')}>
          {data.map((office) => (
            <li key={office.id} className="card office">
              <div>
                <strong>{office.name}</strong>
                <span className="muted small"> ({office.code})</span>
                {office.contact_info && <p className="muted small">{office.contact_info}</p>}
                {office.office_hours && <p className="small">{t('resident.directory.hours', { hours: office.office_hours })}</p>}
                <Link
                  to={`/app/services?office=${office.id}`}
                  className="with-icon small"
                  aria-label={t('resident.directory.servicesLinkLabel', { name: office.name })}
                >
                  <BookOpenText size={16} aria-hidden="true" />
                  {t('resident.directory.servicesLink')}
                </Link>
              </div>
              {office.hotline ? (
                <a className="button button--primary" href={telHref(office.hotline)} aria-label={t('resident.directory.call', { name: office.name })}>
                  <Phone size={18} aria-hidden="true" />
                  {office.hotline}
                </a>
              ) : (
                <span className="muted small">{t('resident.directory.noHotline')}</span>
              )}
            </li>
          ))}
        </ul>
      )}

      {contacts.data && contacts.data.length > 0 && (
        <section className="stack" aria-labelledby="directory-contacts-title">
          <h2 id="directory-contacts-title">{t('resident.directory.contactsTitle')}</h2>
          <ul className="list" aria-label={t('resident.directory.contactsLabel')}>
            {contacts.data.map((contact) => (
              <li key={contact.id} className="card directory-contact">
                <div>
                  <strong>{contact.name}</strong>
                  <span className="muted small"> · {t(`resident.directory.categories.${contact.category}`)}</span>
                  {contact.address && <p className="muted small">{contact.address}</p>}
                </div>
                <a
                  className="button button--primary"
                  href={telHref(contact.phone)}
                  aria-label={t('resident.directory.call', { name: contact.name })}
                >
                  <Phone size={18} aria-hidden="true" />
                  {contact.phone}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {contacts.error && (
        <div className="alert alert--error" role="alert">
          <p>{contacts.error}</p>
          <button type="button" className="button button--small" onClick={contacts.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      <p className="muted small">{t('resident.directory.sampleNote')}</p>
    </section>
  )
}
