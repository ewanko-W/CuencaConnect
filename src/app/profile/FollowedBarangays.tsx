import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAlerts } from '../../lib/alerts/AlertsContext'
import {
  fetchFollowedBarangays,
  followBarangay,
  MAX_FOLLOWED_BARANGAYS,
  unfollowBarangay,
} from '../../lib/alerts/follow'
import { fetchBarangays } from '../../lib/auth/api'
import { useAuth } from '../../lib/auth/AuthContext'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'

/**
 * Up to 5 barangays besides the user's own (for example, where family lives
 * or where they work). Their alerts appear under "My barangays". Open to
 * every signed-in user, verified or not.
 */
export function FollowedBarangays() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { reload: reloadAlerts } = useAlerts()
  const barangays = useAsyncData(fetchBarangays, [])
  const followed = useAsyncData(fetchFollowedBarangays, [])
  const [choice, setChoice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const names = new Map((barangays.data ?? []).map((b) => [b.id, b.name]))
  const list = followed.data ?? []
  const full = list.length >= MAX_FOLLOWED_BARANGAYS
  const options = (barangays.data ?? []).filter((b) => b.id !== profile?.barangay_id && !list.includes(b.id))
  const ownName = profile?.barangay_id ? names.get(profile.barangay_id) : undefined

  async function run(action: () => Promise<void>): Promise<boolean> {
    setBusy(true)
    setError(null)
    try {
      await action()
      followed.reload()
      reloadAlerts()
      return true
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.notSaved'))
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="followed-title">
      <h2 id="followed-title">{t('resident.profile.followed.title')}</h2>
      <p className="muted small">{t('resident.profile.followed.hint', { max: MAX_FOLLOWED_BARANGAYS })}</p>
      {ownName && <p className="small">{t('resident.profile.followed.own', { name: ownName })}</p>}
      {list.length > 0 && (
        <ul className="chip-list" aria-label={t('resident.profile.followed.listLabel')}>
          {list.map((id) => (
            <li key={id} className="chip chip--removable">
              <span>{names.get(id) ?? `#${id}`}</span>
              <button
                type="button"
                className="chip__remove"
                disabled={busy}
                aria-label={t('resident.profile.followed.unfollow', { name: names.get(id) ?? `#${id}` })}
                onClick={() => void run(() => unfollowBarangay(id))}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="muted small">{t('resident.profile.followed.full', { max: MAX_FOLLOWED_BARANGAYS })}</p>
      ) : (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!choice) return
            void run(() => followBarangay(Number(choice))).then((ok) => {
              if (ok) setChoice('')
            })
          }}
        >
          <label className="field field--inline field--grow">
            <span>{t('resident.profile.followed.add')}</span>
            <select value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="">{t('resident.profile.followed.choose')}</option>
              {options.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="button button--small with-icon" disabled={busy || !choice}>
            <Plus size={16} aria-hidden="true" />
            {t('resident.profile.followed.follow')}
          </button>
        </form>
      )}
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
