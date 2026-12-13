import { Trans, useTranslation } from 'react-i18next'
import { CONSENT_VERSION } from '../lib/auth/api'

/**
 * Privacy notice shown at registration (Data Privacy Act of 2012, RA 10173).
 * Changing its meaning requires a new consent version in both the database
 * (public.current_consent_version) and CONSENT_VERSION. The Filipino text
 * is a translation for review (docs/translation-review.md).
 */
export function PrivacyNotice() {
  const { t } = useTranslation()
  const strong = { strong: <strong /> }
  return (
    <section className="privacy-notice" aria-labelledby="privacy-notice-title">
      <h2 id="privacy-notice-title">{t('auth.privacy.title', { version: CONSENT_VERSION })}</h2>
      <p>{t('auth.privacy.intro')}</p>
      <ul>
        <li>
          <Trans i18nKey="auth.privacy.account" components={strong} />
        </li>
        <li>
          <Trans i18nKey="auth.privacy.reports" components={strong} />
        </li>
        <li>
          <Trans i18nKey="auth.privacy.map" components={strong} />
        </li>
        <li>
          <Trans i18nKey="auth.privacy.push" components={strong} />
        </li>
        <li>
          <Trans i18nKey="auth.privacy.id" components={strong} />
        </li>
      </ul>
      <p>{t('auth.privacy.rights')}</p>
    </section>
  )
}
