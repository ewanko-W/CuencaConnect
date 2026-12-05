import { translateServerError } from '../../lib/serverErrors'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { broadcastAlert, checkAlertText, fetchAllAlerts, setAlertActive, type PersonalDataKind } from '../../lib/admin/api'
import type { AlertInput } from '../../lib/admin/types'
import { validateAlert } from '../../lib/admin/validateAlert'
import type { AlertLevel } from '../../lib/alerts/types'
import { fetchBarangays } from '../../lib/auth/api'
import type { Barangay } from '../../lib/auth/types'
import { formatDateTime } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

const EMPTY: AlertInput = {
  titleEn: '',
  bodyEn: '',
  titleFil: '',
  bodyFil: '',
  level: 'advisory',
  scope: 'municipality',
  targetBarangayIds: [],
  expiresInHours: 24,
}

export function AdminAlertsPage() {
  const { t } = useTranslation()
  const alerts = useAsyncData(fetchAllAlerts, [])
  const barangays = useAsyncData(fetchBarangays, [])
  const names = new Map((barangays.data ?? []).map((b) => [b.id, b.name]))

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.alerts.title')}</h1>
        <p className="muted">{t('admin.alerts.intro')}</p>
      </header>
      <div className="two-column">
        <AlertComposer barangays={barangays.data ?? []} onSent={alerts.reload} />
        <section className="stack" aria-labelledby="sent-title">
          <h2 id="sent-title">{t('admin.alerts.recent')}</h2>
          {alerts.error && <p className="alert alert--error">{alerts.error}</p>}
          {(alerts.data ?? []).map((a) => {
            const expired = a.expires_at !== null && new Date(a.expires_at) < new Date()
            return (
              <article key={a.id} className={`card alert-card alert-card--${a.level}${a.is_active && !expired ? '' : ' is-muted'}`}>
                <div className="report-header">
                  <span className={`badge badge--${a.level}`}>{t(`alertLevel.${a.level}`)}</span>
                  <span className="small muted">
                    {!a.is_active
                      ? t('admin.alerts.deactivated')
                      : expired
                        ? t('admin.alerts.expired')
                        : t('admin.alerts.active')}
                  </span>
                </div>
                <h3>{a.title_en}</h3>
                <p className="small">{a.body_en}</p>
                {a.title_fil && (
                  <div className="alert-translation" lang="fil">
                    <p className="small">
                      <strong>{a.title_fil}</strong>
                    </p>
                    <p className="small">{a.body_fil}</p>
                  </div>
                )}
                <p className="muted small">
                  {a.scope === 'municipality'
                    ? t('admin.alerts.allCuenca')
                    : a.target_barangay_ids.map((id) => names.get(id) ?? `#${id}`).join(', ')}{' '}
                  · {formatDateTime(a.starts_at)}
                  {a.expires_at && ` ${t('admin.alerts.until', { date: formatDateTime(a.expires_at) })}`}
                </p>
                {a.is_active && !expired && (
                  <button
                    type="button"
                    className="button button--small"
                    onClick={() => {
                      if (window.confirm(t('admin.alerts.deactivateConfirm')))
                        void setAlertActive(a.id, false).then(alerts.reload)
                    }}
                  >
                    {t('admin.alerts.deactivate')}
                  </button>
                )}
              </article>
            )
          })}
        </section>
      </div>
    </section>
  )
}

export function AlertComposer({ barangays, onSent }: { barangays: Barangay[]; onSent: () => void }) {
  const { t } = useTranslation()
  const [input, setInput] = useState<AlertInput>(EMPTY)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof AlertInput>(key: K, value: AlertInput[K]) => setInput((i) => ({ ...i, [key]: value }))

  function toggleBarangay(id: number) {
    set(
      'targetBarangayIds',
      input.targetBarangayIds.includes(id) ? input.targetBarangayIds.filter((b) => b !== id) : [...input.targetBarangayIds, id],
    )
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSent(false)
    const problem = validateAlert(input)
    setError(problem)
    if (problem) return
    const audience =
      input.scope === 'municipality'
        ? t('admin.alerts.audienceAll')
        : t('admin.alerts.audienceBarangays', { count: input.targetBarangayIds.length })
    const level = t(`alertLevel.${input.level}`).toLowerCase()
    if (!window.confirm(t('admin.alerts.broadcastConfirm', { level, audience }))) return
    setBusy(true)
    try {
      await broadcastAlert(input)
      setInput(EMPTY)
      setSent(true)
      onSent()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.alerts.notSent'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="compose-title" noValidate>
      <h2 id="compose-title">{t('admin.alerts.newAlert')}</h2>
      <fieldset className="segmented">
        <legend>{t('admin.alerts.level')}</legend>
        {(['advisory', 'warning', 'emergency'] as AlertLevel[]).map((level) => (
          <label key={level} className={`segmented__option segmented__option--${level}`}>
            <input type="radio" name="level" checked={input.level === level} onChange={() => set('level', level)} />
            {t(`alertLevel.${level}`)}
          </label>
        ))}
      </fieldset>
      <p className="muted small">{t('admin.alerts.guidance')}</p>
      <fieldset className="stack">
        <legend>{t('admin.alerts.english')}</legend>
        <label className="field">
          <span>{t('admin.alerts.titleEn')}</span>
          <input value={input.titleEn} maxLength={120} onChange={(e) => set('titleEn', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.alerts.messageEn')}</span>
          <textarea rows={4} maxLength={2000} value={input.bodyEn} onChange={(e) => set('bodyEn', e.target.value)} />
        </label>
      </fieldset>
      <fieldset className="stack" lang="fil">
        <legend>{t('admin.alerts.filipino')}</legend>
        <label className="field">
          <span>{t('admin.alerts.titleFil')}</span>
          <input value={input.titleFil} maxLength={120} onChange={(e) => set('titleFil', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.alerts.messageFil')}</span>
          <textarea rows={4} maxLength={2000} value={input.bodyFil} onChange={(e) => set('bodyFil', e.target.value)} />
        </label>
      </fieldset>
      <PersonalDataWarning input={input} />
      <fieldset className="segmented">
        <legend>{t('admin.alerts.sendTo')}</legend>
        <label className="segmented__option">
          <input type="radio" name="scope" checked={input.scope === 'municipality'} onChange={() => set('scope', 'municipality')} />
          {t('admin.alerts.allCuenca')}
        </label>
        <label className="segmented__option">
          <input type="radio" name="scope" checked={input.scope === 'barangay'} onChange={() => set('scope', 'barangay')} />
          {t('admin.alerts.selectedBarangays')}
        </label>
      </fieldset>
      {input.scope === 'barangay' && (
        <fieldset className="checkbox-grid">
          <legend>{t('admin.alerts.barangays')}</legend>
          {barangays.map((b) => (
            <label key={b.id} className="checkbox">
              <input type="checkbox" checked={input.targetBarangayIds.includes(b.id)} onChange={() => toggleBarangay(b.id)} />
              <span>{b.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="field">
        <span>{t('admin.alerts.expiresAfter')}</span>
        <select
          value={input.expiresInHours ?? ''}
          onChange={(e) => set('expiresInHours', e.target.value ? Number(e.target.value) : null)}
        >
          <option value="6">{t('admin.alerts.hours', { count: 6 })}</option>
          <option value="24">{t('admin.alerts.hours', { count: 24 })}</option>
          <option value="72">{t('admin.alerts.days', { count: 3 })}</option>
          <option value="168">{t('admin.alerts.days', { count: 7 })}</option>
          <option value="">{t('admin.alerts.noExpiry')}</option>
        </select>
      </label>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      {sent && (
        <p className="alert alert--success small" role="status">
          {t('admin.alerts.broadcastDone')}
        </p>
      )}
      <button type="submit" className="button button--primary" disabled={busy}>
        {busy ? t('common.sending') : t('admin.alerts.broadcast')}
      </button>
    </form>
  )
}

/**
 * Warns (does not block) when the alert text seems to contain personal
 * data: phone numbers, emails, house addresses, or names. The check runs in
 * the database (alert_text_warnings) shortly after the admin stops typing.
 */
export function PersonalDataWarning({
  input,
  titleKey = 'admin.alerts.warnings.title',
  noteKey = 'admin.alerts.warnings.note',
}: {
  input: Pick<AlertInput, 'titleEn' | 'bodyEn' | 'titleFil' | 'bodyFil'>
  titleKey?: 'admin.alerts.warnings.title' | 'admin.announcements.warningTitle'
  noteKey?: 'admin.alerts.warnings.note' | 'admin.announcements.warningNote'
}) {
  const { t } = useTranslation()
  const [kinds, setKinds] = useState<PersonalDataKind[]>([])
  const { titleEn, bodyEn, titleFil, bodyFil } = input

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      if (!(titleEn + bodyEn + titleFil + bodyFil).trim()) {
        setKinds([])
        return
      }
      checkAlertText({ titleEn, bodyEn, titleFil, bodyFil })
        .then((found) => {
          if (active) setKinds(found)
        })
        .catch(() => {
          // The warning is a convenience; the alert can still be sent.
        })
    }, 600)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [titleEn, bodyEn, titleFil, bodyFil])

  if (kinds.length === 0) return null
  return (
    <div className="alert alert--warning small" role="status">
      <p>{t(titleKey)}</p>
      <ul>
        {kinds.map((kind) => (
          <li key={kind}>{t(`admin.alerts.warnings.${kind}`)}</li>
        ))}
      </ul>
      <p>{t(noteKey)}</p>
    </div>
  )
}
