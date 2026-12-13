import { ArrowLeft } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { fetchIdTypes, type IdType } from '../../lib/verification/api'
import { createIdType, updateIdType, validateIdTypeName } from '../../lib/verification/adminApi'

function errorText(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback
  if (/accepted_id_types_name_key|duplicate key/i.test(err.message)) return fallback
  return translateServerError(err.message)
}

/**
 * /admin/verifications/id-types: the ID types residents may choose
 * (accepted_id_types; admin writes are audited). A type in use cannot be
 * deleted, so it is deactivated instead: residents no longer see it, and
 * existing verifications keep their type.
 */
export function AdminIdTypesPage() {
  const { t } = useTranslation()
  const types = useAsyncData(fetchIdTypes, [])

  return (
    <section className="stack">
      <Link to="/admin/verifications" className="back-link">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('admin.verifications.back')}
      </Link>
      <header className="page-header">
        <h1>{t('admin.idTypes.title')}</h1>
        <p className="muted">{t('admin.idTypes.intro')}</p>
      </header>
      <AddIdType nextOrder={((types.data ?? []).at(-1)?.sort_order ?? 0) + 10} onAdded={types.reload} />
      {types.error && (
        <p className="alert alert--error" role="alert">
          {types.error}
        </p>
      )}
      <ul className="list" aria-label={t('admin.idTypes.listLabel')}>
        {(types.data ?? []).map((type) => (
          <IdTypeRow key={`${type.id}-${type.name}-${type.sort_order}-${type.is_active}`} type={type} onSaved={types.reload} />
        ))}
      </ul>
    </section>
  )
}

function AddIdType({ nextOrder, onAdded }: { nextOrder: number; onAdded: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateIdTypeName(name)
    if (problem) {
      setError(t(`admin.idTypes.${problem}`))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await createIdType({ name, sort_order: Math.min(nextOrder, 999) })
      setName('')
      onAdded()
    } catch (err) {
      setError(errorText(err, t('admin.idTypes.duplicate')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate aria-labelledby="add-id-type-title">
      <h2 id="add-id-type-title">{t('admin.idTypes.addTitle')}</h2>
      <label className="field">
        <span>{t('admin.idTypes.name')}</span>
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-invalid={error ? true : undefined} />
      </label>
      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}
      <div>
        <button type="submit" className="button button--primary" disabled={busy}>
          {t('admin.idTypes.add')}
        </button>
      </div>
    </form>
  )
}

function IdTypeRow({ type, onSaved }: { type: IdType; onSaved: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(type.name)
  const [order, setOrder] = useState(String(type.sort_order))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(patch: Parameters<typeof updateIdType>[1]) {
    setBusy(true)
    setError(null)
    try {
      await updateIdType(type.id, patch)
      onSaved()
    } catch (err) {
      setError(errorText(err, t('admin.idTypes.duplicate')))
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateIdTypeName(name)
    const sort = Number(order)
    if (problem) return setError(t(`admin.idTypes.${problem}`))
    if (!Number.isInteger(sort) || sort < 0 || sort > 999) return setError(t('admin.idTypes.orderRange'))
    void save({ name, sort_order: sort })
  }

  return (
    <li className="card stack">
      <form className="id-type-row" onSubmit={submit} noValidate aria-label={type.name}>
        <label className="field">
          <span>{t('admin.idTypes.name')}</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.idTypes.order')}</span>
          <input type="number" min={0} max={999} step={1} inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value)} />
        </label>
        <div className="button-row">
          <button type="submit" className="button button--small" disabled={busy}>
            {t('admin.idTypes.save')}
          </button>
          <button
            type="button"
            className="button button--small"
            disabled={busy}
            onClick={() => void save({ is_active: !type.is_active })}
            aria-label={t(type.is_active ? 'admin.idTypes.deactivateLabel' : 'admin.idTypes.activateLabel', { name: type.name })}
          >
            {t(type.is_active ? 'admin.idTypes.deactivate' : 'admin.idTypes.activate')}
          </button>
        </div>
      </form>
      <p className="small">
        <span className={`badge ${type.is_active ? '' : 'badge--warning'}`}>
          {t(type.is_active ? 'admin.idTypes.active' : 'admin.idTypes.inactive')}
        </span>
      </p>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}
