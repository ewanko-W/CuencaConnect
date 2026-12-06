import { LogOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LanguageToggle } from '../components/i18n/LanguageToggle'
import { TimingSettingsPanel } from '../components/timing/TimingSettingsPanel'
import { useAuth } from '../lib/auth/AuthContext'
import { FollowedBarangays } from './profile/FollowedBarangays'
import { PushSettings } from './profile/PushSettings'

export function AppProfile() {
  const { t } = useTranslation()
  const { profile, session, signOut } = useAuth()

  return (
    <section className="stack">
      <h1>{t('resident.profile.title')}</h1>
      <dl className="card details">
        <dt>{t('resident.profile.displayName')}</dt>
        <dd>{profile?.display_name}</dd>
        <dt>{t('resident.profile.email')}</dt>
        <dd>{session?.user.email}</dd>
        <dt>{t('resident.profile.verification')}</dt>
        <dd>{profile && t(`resident.verificationStatus.${profile.verification_status}`)}</dd>
      </dl>
      <section className="card stack" aria-labelledby="profile-language">
        <h2 id="profile-language">{t('resident.profile.language')}</h2>
        <LanguageToggle />
      </section>
      <FollowedBarangays />
      <PushSettings />
      <TimingSettingsPanel />
      <button type="button" className="button with-icon" onClick={() => void signOut()}>
        <LogOut size={18} aria-hidden="true" />
        {t('common.signOut')}
      </button>
    </section>
  )
}
