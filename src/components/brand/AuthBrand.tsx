import { useTranslation } from 'react-i18next'
import { BrandLogo } from './BrandLogo'

/** The large logo, name, and place shown above the sign-in and register cards. */
export function AuthBrand() {
  const { t } = useTranslation()
  return (
    <header className="auth-brand">
      <BrandLogo size={72} />
      <p className="auth-brand__name">CuencaConnect</p>
      <p className="auth-brand__place">{t('auth.place')}</p>
    </header>
  )
}
