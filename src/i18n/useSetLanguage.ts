import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { updateProfileLanguage } from '../lib/auth/api'
import { useAuth } from '../lib/auth/AuthContext'
import { normalizeLanguage, type AppLanguage } from './index'

/**
 * Changes the UI language. The choice is remembered in this browser (by the
 * language detector) and, when signed in, saved to profiles.language.
 */
export function useSetLanguage(): { language: AppLanguage; setLanguage: (language: AppLanguage) => Promise<void> } {
  const { i18n } = useTranslation()
  const { session, configured, refreshProfile } = useAuth()
  const userId = session?.user.id

  const setLanguage = useCallback(
    async (language: AppLanguage) => {
      await i18n.changeLanguage(language)
      if (userId && configured) {
        try {
          await updateProfileLanguage(userId, language)
          refreshProfile()
        } catch {
          // Offline or not saved: the browser still remembers the choice.
        }
      }
    },
    [configured, i18n, refreshProfile, userId],
  )

  return { language: normalizeLanguage(i18n.resolvedLanguage ?? i18n.language), setLanguage }
}
