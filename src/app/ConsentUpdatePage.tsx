import { LogOut } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { PrivacyNotice } from '../components/PrivacyNotice'
import { acceptCurrentConsent } from '../lib/auth/api'
import { useAuth } from '../lib/auth/AuthContext'

/**
 * Shown in place of the resident area until the signed-in resident accepts
 * the current privacy notice (accept_current_consent). The database also
 * refuses reports, votes, and the map until then.
 */
export function ConsentUpdatePage() {
  const { t } = useTranslation()
  const { refreshProfile, signOut } = useAuth()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function accept(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await acceptCurrentConsent()
      refreshProfile()
    } catch {
      setError(t('resident.consentUpdate.failed'))
      setBusy(false)
    }
  }

  return (
    <section className="stack" aria-labelledby="consent-update-title">
      <h1 id="consent-update-title">{t('resident.consentUpdate.title')}</h1>
      <p>{t('resident.consentUpdate.intro')}</p>
      <p className="alert alert--warning small">{t('resident.consentUpdate.changes')}</p>
      <PrivacyNotice />
      <form className="card stack" onSubmit={accept}>
        <label className="checkbox">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>{t('resident.consentUpdate.agree')}</span>
        </label>
        {error && (
          <p className="alert alert--error small" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button--primary" disabled={!agreed || busy}>
          {busy ? t('resident.consentUpdate.accepting') : t('resident.consentUpdate.accept')}
        </button>
        <button type="button" className="button with-icon" onClick={() => void signOut()}>
          <LogOut size={18} aria-hidden="true" />
          {t('common.signOut')}
        </button>
      </form>
    </section>
  )
}
