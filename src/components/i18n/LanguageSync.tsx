import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../lib/auth/AuthContext'

/**
 * Once signed in, the language saved in the user's profile wins over the
 * browser's: it is applied when the profile loads or its language changes.
 */
export function LanguageSync() {
  const { i18n } = useTranslation()
  const { profile } = useAuth()
  const profileId = profile?.id
  const profileLanguage = profile?.language

  useEffect(() => {
    if (profileId && profileLanguage && i18n.resolvedLanguage !== profileLanguage) {
      void i18n.changeLanguage(profileLanguage)
    }
  }, [i18n, profileId, profileLanguage])

  return null
}
