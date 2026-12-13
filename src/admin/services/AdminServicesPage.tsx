import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  deleteService,
  emptyService,
  fetchCharterOffices,
  fetchOfficeServices,
  formatFee,
  moveItem,
  parseContactNumbers,
  saveService,
  serviceInput,
  updateOfficeContact,
  validateOfficeContact,
  validateService,
} from '../../lib/civic/services'
import type { CharterOffice, ServiceInput } from '../../lib/civic/types'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'

/** /admin/services: the Citizen's Charter of each office. */
export function AdminServicesPage() {
  const { t } = useTranslation()
  const offices = useAsyncData(fetchCharterOffices, [])
  const [chosenId, setChosenId] = useState<number | null>(null)
  const officeId = chosenId ?? offices.data?.[0]?.id ?? null
  const office = (offices.data ?? []).find((o) => o.id === officeId) ?? null

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.services.title')}</h1>
        <p className="muted">{t('admin.services.intro')}</p>
      </header>
      {offices.error && <p className="alert alert--error">{offices.error}</p>}
      <label className="field">
        <span>{t('admin.services.office')}</span>
        <select value={officeId ?? ''} onChange={(e) => setChosenId(Number(e.target.value))}>
          {(offices.data ?? []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      {office && (
        <>
          <OfficeContactForm key={`contact-${office.id}`} office={office} onSaved={offices.reload} />
          <OfficeServices key={`services-${office.id}`} officeId={office.id} />
        </>
      )}
    </section>
  )
}

function OfficeContactForm({ office, onSaved }: { office: CharterOffice; onSaved: () => void }) {
  const { t } = useTranslation()
  const [hours, setHours] = useState(office.office_hours ?? '')
  const [numbers, setNumbers] = useState(office.contact_numbers.join('\n'))
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const list = parseContactNumbers(numbers)
    const problem = validateOfficeContact(hours, list)
    if (problem) {
      setMessage({ kind: 'error', text: problem })
      return
    }
    setBusy(true)
    try {
      await updateOfficeContact(office.id, hours, list)
      setMessage({ kind: 'success', text: t('admin.services.contactSaved') })
      onSaved()
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? translateServerError(err.message) : t('admin.services.notSaved') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="contact-title" noValidate>
      <h2 id="contact-title">{t('admin.services.contactTitle')}</h2>
      <div className="two-column">
        <label className="field">
          <span>{t('admin.services.hours')}</span>
          <textarea rows={3} maxLength={200} value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.services.numbers')}</span>
          <textarea rows={3} value={numbers} onChange={(e) => setNumbers(e.target.value)} />
        </label>
      </div>
      {message && (
        <p className={`alert alert--${message.kind} small`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      <button type="submit" className="button" disabled={busy}>
        {busy ? t('common.saving') : t('admin.services.saveContact')}
      </button>
    </form>
  )
}

function OfficeServices({ officeId }: { officeId: number }) {
  const { t } = useTranslation()
  const services = useAsyncData(() => fetchOfficeServices(officeId), [officeId])
  const [editing, setEditing] = useState<ServiceInput>(() => emptyService(officeId))
  const [formKey, setFormKey] = useState(0)
  const [saved, setSaved] = useState(false)

  function open(input: ServiceInput) {
    setSaved(false)
    setEditing(input)
    setFormKey((k) => k + 1)
  }

  return (
    <div className="two-column">
      <section className="stack" aria-labelledby="services-title">
        <div className="report-header">
          <h2 id="services-title">{t('admin.services.servicesTitle')}</h2>
          <button type="button" className="button button--small with-icon" onClick={() => open(emptyService(officeId))}>
            <Plus size={16} aria-hidden="true" />
            {t('admin.services.newService')}
          </button>
        </div>
        {services.error && <p className="alert alert--error">{services.error}</p>}
        {saved && (
          <p className="alert alert--success small" role="status">
            {t('admin.services.saved')}
          </p>
        )}
        {services.data && services.data.length === 0 && <p className="muted">{t('admin.services.none')}</p>}
        <ul className="list">
          {(services.data ?? []).map((s) => (
            <li key={s.id} className="card list__item">
              <span className="stack-tight">
                <strong>{s.name}</strong>
                <span className="muted small">
                  {[formatFee(s.fee_amount), s.processing_time].filter(Boolean).join(' · ')}
                </span>
                {!s.is_published && <span className="badge badge--status-draft">{t('admin.services.draft')}</span>}
              </span>
              <button
                type="button"
                className="button button--small with-icon"
                aria-label={t('admin.services.editLabel', { name: s.name })}
                onClick={() => open(serviceInput(s))}
              >
                <Pencil size={16} aria-hidden="true" />
                {t('admin.announcements.edit')}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <ServiceEditor
        key={formKey}
        initial={editing}
        onSaved={() => {
          open(emptyService(officeId))
          setSaved(true)
          services.reload()
        }}
      />
    </div>
  )
}

export function ServiceEditor({ initial, onSaved }: { initial: ServiceInput; onSaved: () => void }) {
  const { t } = useTranslation()
  const [input, setInput] = useState<ServiceInput>(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ServiceInput>(key: K, value: ServiceInput[K]) => setInput((i) => ({ ...i, [key]: value }))

  function setRequirement(index: number, key: keyof ServiceInput['requirements'][number], value: string) {
    set('requirements', input.requirements.map((r, i) => (i === index ? { ...r, [key]: value } : r)))
  }
  function setStep(index: number, key: keyof ServiceInput['steps'][number], value: string) {
    set('steps', input.steps.map((s, i) => (i === index ? { ...s, [key]: value } : s)))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateService(input)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      await saveService(input)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.services.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!input.id || !window.confirm(t('admin.services.deleteConfirm'))) return
    setBusy(true)
    try {
      await deleteService(input.id)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.services.notSaved'))
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="service-editor-title" noValidate>
      <h2 id="service-editor-title">{input.id ? t('admin.services.editService') : t('admin.services.newService')}</h2>
      <label className="field">
        <span>{t('admin.services.name')}</span>
        <input value={input.name} maxLength={150} onChange={(e) => set('name', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.services.description')}</span>
        <textarea rows={3} maxLength={2000} value={input.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.services.whoMayAvail')}</span>
        <input value={input.whoMayAvail} maxLength={500} onChange={(e) => set('whoMayAvail', e.target.value)} />
      </label>
      <div className="filter-bar">
        <label className="field">
          <span>{t('admin.services.feeAmount')}</span>
          <input inputMode="decimal" value={input.feeAmount} onChange={(e) => set('feeAmount', e.target.value)} />
        </label>
        <label className="field field--grow">
          <span>{t('admin.services.feeNote')}</span>
          <input value={input.feeNote} maxLength={300} onChange={(e) => set('feeNote', e.target.value)} />
        </label>
      </div>
      <div className="filter-bar">
        <label className="field field--grow">
          <span>{t('admin.services.processingTime')}</span>
          <input value={input.processingTime} maxLength={100} onChange={(e) => set('processingTime', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.services.sortOrder')}</span>
          <input inputMode="numeric" value={input.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} />
        </label>
      </div>

      <fieldset className="stack">
        <legend>{t('admin.services.requirements')}</legend>
        <ol className="editable-list">
          {input.requirements.map((r, index) => {
            const item = t('admin.services.requirement', { number: index + 1 })
            return (
              <li key={index} className="editable-list__item">
                <div className="filter-bar">
                  <label className="field field--grow">
                    <span>{item}</span>
                    <input value={r.requirement} maxLength={300} onChange={(e) => setRequirement(index, 'requirement', e.target.value)} />
                  </label>
                  <label className="field field--grow">
                    <span>{t('admin.services.whereToSecure')}</span>
                    <input value={r.whereToSecure} maxLength={200} onChange={(e) => setRequirement(index, 'whereToSecure', e.target.value)} />
                  </label>
                </div>
                <ItemButtons
                  item={item}
                  index={index}
                  count={input.requirements.length}
                  onMove={(d) => set('requirements', moveItem(input.requirements, index, d))}
                  onRemove={() => set('requirements', input.requirements.filter((_, i) => i !== index))}
                />
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          className="button button--small with-icon"
          onClick={() => set('requirements', [...input.requirements, { requirement: '', whereToSecure: '' }])}
        >
          <Plus size={16} aria-hidden="true" />
          {t('admin.services.addRequirement')}
        </button>
      </fieldset>

      <fieldset className="stack">
        <legend>{t('admin.services.steps')}</legend>
        <p className="muted small">{t('admin.services.responsibleHint')}</p>
        <ol className="editable-list">
          {input.steps.map((s, index) => {
            const item = t('admin.services.step', { number: index + 1 })
            return (
              <li key={index} className="editable-list__item">
                <p>
                  <strong>{item}</strong>
                </p>
                <label className="field">
                  <span>{t('admin.services.clientStep')}</span>
                  <input value={s.clientStep} maxLength={500} onChange={(e) => setStep(index, 'clientStep', e.target.value)} />
                </label>
                <label className="field">
                  <span>{t('admin.services.officeAction')}</span>
                  <input value={s.officeAction} maxLength={500} onChange={(e) => setStep(index, 'officeAction', e.target.value)} />
                </label>
                <div className="filter-bar">
                  <label className="field">
                    <span>{t('admin.services.stepFee')}</span>
                    <input inputMode="decimal" value={s.stepFee} onChange={(e) => setStep(index, 'stepFee', e.target.value)} />
                  </label>
                  <label className="field">
                    <span>{t('admin.services.duration')}</span>
                    <input value={s.duration} maxLength={100} onChange={(e) => setStep(index, 'duration', e.target.value)} />
                  </label>
                  <label className="field field--grow">
                    <span>{t('admin.services.responsibleUnit')}</span>
                    <input value={s.responsibleUnit} maxLength={150} onChange={(e) => setStep(index, 'responsibleUnit', e.target.value)} />
                  </label>
                </div>
                <ItemButtons
                  item={item}
                  index={index}
                  count={input.steps.length}
                  onMove={(d) => set('steps', moveItem(input.steps, index, d))}
                  onRemove={() => set('steps', input.steps.filter((_, i) => i !== index))}
                />
              </li>
            )
          })}
        </ol>
        <button
          type="button"
          className="button button--small with-icon"
          onClick={() =>
            set('steps', [...input.steps, { clientStep: '', officeAction: '', stepFee: '', duration: '', responsibleUnit: '' }])
          }
        >
          <Plus size={16} aria-hidden="true" />
          {t('admin.services.addStep')}
        </button>
      </fieldset>

      <label className="checkbox">
        <input type="checkbox" checked={input.isPublished} onChange={(e) => set('isPublished', e.target.checked)} />
        <span>{t('admin.services.isPublished')}</span>
      </label>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('common.saving') : t('admin.services.save')}
        </button>
        {input.id && (
          <button type="button" className="button button--danger with-icon" disabled={busy} onClick={() => void remove()}>
            <Trash2 size={16} aria-hidden="true" />
            {t('admin.services.delete')}
          </button>
        )}
      </div>
    </form>
  )
}

export function ItemButtons({
  item,
  index,
  count,
  onMove,
  onRemove,
}: {
  item: string
  index: number
  count: number
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="button-row">
      <button type="button" className="button button--small" disabled={index === 0} aria-label={t('admin.services.moveUp', { item })} onClick={() => onMove(-1)}>
        <ArrowUp size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="button button--small"
        disabled={index === count - 1}
        aria-label={t('admin.services.moveDown', { item })}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={16} aria-hidden="true" />
      </button>
      <button type="button" className="button button--small" aria-label={t('admin.services.remove', { item })} onClick={onRemove}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
