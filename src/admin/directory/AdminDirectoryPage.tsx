import { Pencil, Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { DIRECTORY_CATEGORIES, type DirectoryContact } from '../../lib/directory/api'
import {
  fetchAllContacts,
  fetchAllOffices,
  saveDirectoryContact,
  setDirectoryContactActive,
  updateOffice,
  validateContactEdit,
  validateOfficeEdit,
  type AdminOffice,
  type ContactEdit,
  type OfficeEdit,
} from '../../lib/directory/adminApi'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'

function errorText(err: unknown): string {
  return err instanceof Error ? translateServerError(err.message) : String(err)
}

/**
 * /admin/directory: edits the resident directory (Hotlines and Offices).
 * Offices are edited only through update_office (name, hotline, contact
 * information, active); their code and report type are shown read-only
 * because routing depends on them. Other contacts (directory_contacts) are
 * never offices, so they never reach the office picker or routing.
 */
export function AdminDirectoryPage() {
  const { t } = useTranslation()
  const offices = useAsyncData(fetchAllOffices, [])
  const contacts = useAsyncData(fetchAllContacts, [])
  const [status, setStatus] = useState<string | null>(null)
  const [editingOffice, setEditingOffice] = useState<AdminOffice | null>(null)
  const [editingContact, setEditingContact] = useState<DirectoryContact | 'new' | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function toggleContact(contact: DirectoryContact) {
    setBusyId(contact.id)
    setRowError(null)
    setStatus(null)
    try {
      await setDirectoryContactActive(contact.id, !contact.is_active)
      setStatus(t(contact.is_active ? 'admin.directory.contactDeactivated' : 'admin.directory.contactActivated'))
      contacts.reload()
    } catch (err) {
      setRowError(errorText(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.directory.title')}</h1>
        <p className="muted">{t('admin.directory.intro')}</p>
      </header>
      <p role="status" className={status ? 'alert alert--success' : 'visually-hidden'}>
        {status}
      </p>

      <section className="stack" aria-labelledby="directory-offices-title">
        <h2 id="directory-offices-title">{t('admin.directory.officesTitle')}</h2>
        <p className="muted small">{t('admin.directory.officesIntro')}</p>
        {editingOffice && (
          <OfficeForm
            key={editingOffice.id}
            office={editingOffice}
            onCancel={() => setEditingOffice(null)}
            onSaved={() => {
              setEditingOffice(null)
              setStatus(t('admin.directory.officeSaved'))
              offices.reload()
            }}
          />
        )}
        {offices.loading && !offices.data && <p role="status">{t('admin.directory.loading')}</p>}
        {offices.error && (
          <div className="alert alert--error" role="alert">
            <p>{translateServerError(offices.error)}</p>
            <button type="button" className="button button--small" onClick={offices.reload}>
              {t('common.tryAgain')}
            </button>
          </div>
        )}
        {offices.data && (
          <div className="table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">{t('admin.directory.officesLabel')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('admin.directory.code')}</th>
                  <th scope="col">{t('admin.directory.name')}</th>
                  <th scope="col">{t('admin.directory.reportType')}</th>
                  <th scope="col">{t('admin.directory.hotline')}</th>
                  <th scope="col">{t('admin.directory.contactInfo')}</th>
                  <th scope="col">{t('admin.directory.status')}</th>
                  <th scope="col">{t('admin.directory.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {offices.data.map((office) => (
                  <tr key={office.id}>
                    <td>
                      <code>{office.code}</code>
                    </td>
                    <td>{office.name}</td>
                    <td>{t(`admin.directory.types.${office.handles_type}`)}</td>
                    <td>{office.hotline ?? <span className="muted">{t('admin.directory.none')}</span>}</td>
                    <td className="wrap-anywhere">
                      {office.contact_info ?? <span className="muted">{t('admin.directory.none')}</span>}
                    </td>
                    <td>
                      <span className={`badge ${office.is_active ? '' : 'badge--warning'}`}>
                        {t(office.is_active ? 'admin.directory.active' : 'admin.directory.inactive')}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button button--small with-icon"
                        onClick={() => {
                          setStatus(null)
                          setEditingOffice(office)
                        }}
                        aria-label={t('admin.directory.editLabel', { name: office.name })}
                      >
                        <Pencil size={16} aria-hidden="true" />
                        {t('admin.directory.edit')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="stack" aria-labelledby="directory-contacts-title">
        <h2 id="directory-contacts-title">{t('admin.directory.contactsTitle')}</h2>
        <p className="muted small">{t('admin.directory.contactsIntro')}</p>
        {editingContact ? (
          <ContactForm
            key={editingContact === 'new' ? 'new' : editingContact.id}
            contact={editingContact === 'new' ? null : editingContact}
            nextOrder={Math.min(((contacts.data ?? []).at(-1)?.sort_order ?? 0) + 10, 999)}
            onCancel={() => setEditingContact(null)}
            onSaved={() => {
              setEditingContact(null)
              setStatus(t('admin.directory.contactSaved'))
              contacts.reload()
            }}
          />
        ) : (
          <div>
            <button
              type="button"
              className="button button--primary with-icon"
              onClick={() => {
                setStatus(null)
                setEditingContact('new')
              }}
            >
              <Plus size={18} aria-hidden="true" />
              {t('admin.directory.addContact')}
            </button>
          </div>
        )}
        {rowError && (
          <p className="alert alert--error" role="alert">
            {rowError}
          </p>
        )}
        {contacts.error && (
          <div className="alert alert--error" role="alert">
            <p>{translateServerError(contacts.error)}</p>
            <button type="button" className="button button--small" onClick={contacts.reload}>
              {t('common.tryAgain')}
            </button>
          </div>
        )}
        {contacts.data && contacts.data.length === 0 && <p className="muted">{t('admin.directory.noContacts')}</p>}
        {contacts.data && contacts.data.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <caption className="visually-hidden">{t('admin.directory.contactsLabel')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('admin.directory.name')}</th>
                  <th scope="col">{t('admin.directory.category')}</th>
                  <th scope="col">{t('admin.directory.phone')}</th>
                  <th scope="col">{t('admin.directory.addressColumn')}</th>
                  <th scope="col">{t('admin.directory.order')}</th>
                  <th scope="col">{t('admin.directory.status')}</th>
                  <th scope="col">{t('admin.directory.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {contacts.data.map((contact) => (
                  <tr key={contact.id}>
                    <td>{contact.name}</td>
                    <td>{t(`resident.directory.categories.${contact.category}`)}</td>
                    <td>{contact.phone}</td>
                    <td className="wrap-anywhere">
                      {contact.address ?? <span className="muted">{t('admin.directory.none')}</span>}
                    </td>
                    <td>{contact.sort_order}</td>
                    <td>
                      <span className={`badge ${contact.is_active ? '' : 'badge--warning'}`}>
                        {t(contact.is_active ? 'admin.directory.active' : 'admin.directory.inactive')}
                      </span>
                    </td>
                    <td>
                      <div className="button-row">
                        <button
                          type="button"
                          className="button button--small with-icon"
                          onClick={() => {
                            setStatus(null)
                            setEditingContact(contact)
                          }}
                          aria-label={t('admin.directory.editLabel', { name: contact.name })}
                        >
                          <Pencil size={16} aria-hidden="true" />
                          {t('admin.directory.edit')}
                        </button>
                        <button
                          type="button"
                          className="button button--small"
                          disabled={busyId === contact.id}
                          onClick={() => void toggleContact(contact)}
                          aria-label={t(
                            contact.is_active ? 'admin.directory.deactivateLabel' : 'admin.directory.activateLabel',
                            { name: contact.name },
                          )}
                        >
                          {t(contact.is_active ? 'admin.directory.deactivate' : 'admin.directory.activate')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  )
}

/** Moves focus to a form's heading when it opens, so keyboard users land in it. */
function useFocusOnOpen() {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return ref
}

function OfficeForm({ office, onCancel, onSaved }: { office: AdminOffice; onCancel: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const heading = useFocusOnOpen()
  const [edit, setEdit] = useState<OfficeEdit>({
    name: office.name,
    hotline: office.hotline ?? '',
    contact_info: office.contact_info ?? '',
    is_active: office.is_active,
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof OfficeEdit>(key: K, value: OfficeEdit[K]) => setEdit((prev) => ({ ...prev, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateOfficeEdit(edit)
    if (problem) {
      setError(t(`admin.directory.${problem}`))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updateOffice(office.id, edit)
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate aria-labelledby="edit-office-title">
      <h3 id="edit-office-title" tabIndex={-1} ref={heading}>
        {t('admin.directory.editOfficeTitle')}
      </h3>
      <dl className="detail-list">
        <div>
          <dt>{t('admin.directory.code')}</dt>
          <dd>
            <code>{office.code}</code>
          </dd>
        </div>
        <div>
          <dt>{t('admin.directory.reportType')}</dt>
          <dd>{t(`admin.directory.types.${office.handles_type}`)}</dd>
        </div>
      </dl>
      <p className="muted small">{t('admin.directory.readOnlyNote')}</p>
      <label className="field">
        <span>{t('admin.directory.name')}</span>
        <input value={edit.name} maxLength={120} required onChange={(e) => set('name', e.target.value)} />
      </label>
      <div className="field">
        <label htmlFor="office-hotline">{t('admin.directory.hotline')}</label>
        <input
          id="office-hotline"
          value={edit.hotline}
          maxLength={40}
          type="tel"
          inputMode="tel"
          aria-describedby="office-hotline-help"
          onChange={(e) => set('hotline', e.target.value)}
        />
        <span id="office-hotline-help" className="muted small">
          {t('admin.directory.hotlineHelp')}
        </span>
      </div>
      <label className="field">
        <span>{t('admin.directory.contactInfo')}</span>
        <textarea value={edit.contact_info} maxLength={500} rows={3} onChange={(e) => set('contact_info', e.target.value)} />
      </label>
      <label className="switch">
        <input type="checkbox" role="switch" checked={edit.is_active} onChange={(e) => set('is_active', e.target.checked)} />
        <span>{t('admin.directory.activeSwitch')}</span>
      </label>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('admin.directory.saving') : t('admin.directory.save')}
        </button>
        <button type="button" className="button" onClick={onCancel} disabled={busy}>
          {t('admin.directory.cancel')}
        </button>
      </div>
    </form>
  )
}

function ContactForm({
  contact,
  nextOrder,
  onCancel,
  onSaved,
}: {
  contact: DirectoryContact | null
  nextOrder: number
  onCancel: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const heading = useFocusOnOpen()
  const [edit, setEdit] = useState<ContactEdit>({
    name: contact?.name ?? '',
    category: contact?.category ?? '',
    phone: contact?.phone ?? '',
    address: contact?.address ?? '',
    sort_order: String(contact?.sort_order ?? nextOrder),
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ContactEdit>(key: K, value: ContactEdit[K]) => setEdit((prev) => ({ ...prev, [key]: value }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateContactEdit(edit)
    if (problem) {
      setError(t(`admin.directory.${problem}`))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await saveDirectoryContact(contact?.id ?? null, edit)
      onSaved()
    } catch (err) {
      setError(errorText(err))
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate aria-labelledby="contact-form-title">
      <h3 id="contact-form-title" tabIndex={-1} ref={heading}>
        {t(contact ? 'admin.directory.editContactTitle' : 'admin.directory.addContactTitle')}
      </h3>
      <label className="field">
        <span>{t('admin.directory.name')}</span>
        <input value={edit.name} maxLength={120} required onChange={(e) => set('name', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.directory.category')}</span>
        <select value={edit.category} required onChange={(e) => set('category', e.target.value as ContactEdit['category'])}>
          <option value="">{t('admin.directory.chooseCategory')}</option>
          {DIRECTORY_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {t(`resident.directory.categories.${category}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <label htmlFor="contact-phone">{t('admin.directory.phone')}</label>
        <input
          id="contact-phone"
          value={edit.phone}
          maxLength={40}
          type="tel"
          inputMode="tel"
          required
          aria-describedby="contact-phone-help"
          onChange={(e) => set('phone', e.target.value)}
        />
        <span id="contact-phone-help" className="muted small">
          {t('admin.directory.hotlineHelp')}
        </span>
      </div>
      <label className="field">
        <span>{t('admin.directory.address')}</span>
        <input value={edit.address} maxLength={300} onChange={(e) => set('address', e.target.value)} />
      </label>
      <div className="field">
        <label htmlFor="contact-order">{t('admin.directory.order')}</label>
        <input
          id="contact-order"
          value={edit.sort_order}
          type="number"
          min={0}
          max={999}
          step={1}
          inputMode="numeric"
          aria-describedby="contact-order-help"
          onChange={(e) => set('sort_order', e.target.value)}
        />
        <span id="contact-order-help" className="muted small">
          {t('admin.directory.orderHelp')}
        </span>
      </div>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('admin.directory.saving') : t('admin.directory.save')}
        </button>
        <button type="button" className="button" onClick={onCancel} disabled={busy}>
          {t('admin.directory.cancel')}
        </button>
      </div>
    </form>
  )
}
