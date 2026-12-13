import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { signInWithEmail } from '../../lib/auth/api'
import { useAuth } from '../../lib/auth/AuthContext'
import { OfflineBanner } from '../../pwa/OfflineBanner'
import { LanguageToggle } from '../i18n/LanguageToggle'
import { BrandLogo } from '../brand/BrandLogo'

export type LoginArea = 'app' | 'admin' | 'office'

/**
 * Email and password sign-in, shared by the three areas. After success the
 * RedirectIfSignedIn wrapper sends the user to their own role's area, so a
 * resident who signs in on /admin/login lands on /app.
 */
export function LoginPage({ area }: { area: LoginArea }) {
  const { t } = useTranslation()
  const { configured } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signInWithEmail(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.signInFailed'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={`auth-page auth-page--${area}`}>
      <form className="card form" onSubmit={handleSubmit} noValidate>
        <div className="auth-page__top">
          <p className="brand brand--dark">
            <BrandLogo size={32} />
            CuencaConnect
          </p>
          <LanguageToggle />
        </div>
        <h1>{t(`auth.title.${area}`)}</h1>
        <OfflineBanner context="auth" />

        {!configured && <p className="alert alert--warning">{t('common.notConfigured')}</p>}

        <label className="field">
          <span>{t('auth.email')}</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>

        <label className="field">
          <span>{t('auth.password')}</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>

        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="button button--primary" disabled={submitting}>
          {submitting ? t('auth.signingIn') : t('auth.signIn')}
        </button>

        {area === 'app' ? (
          <p className="muted">
            {t('auth.newHere')} <Link to="/app/register">{t('auth.createAccountLink')}</Link>
          </p>
        ) : (
          <p className="muted">{t('auth.staffAccounts')}</p>
        )}
      </form>
    </main>
  )
}
