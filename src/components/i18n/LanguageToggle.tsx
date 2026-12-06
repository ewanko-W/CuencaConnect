import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { SUPPORTED_LANGUAGES } from '../../i18n'
import { useSetLanguage } from '../../i18n/useSetLanguage'

const SHORT_CODES = { en: 'EN', fil: 'FIL' } as const

/** EN | FIL switch shown on the login, register, and profile screens. */
export function LanguageToggle() {
  const { t } = useTranslation()
  const { language, setLanguage } = useSetLanguage()

  return (
    <div className="language-toggle" role="group" aria-label={t('common.language.label')}>
      <Languages size={18} aria-hidden="true" />
      {SUPPORTED_LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          className="language-toggle__option"
          aria-pressed={language === code}
          // The accessible name starts with the visible code (WCAG 2.5.3, label in name).
          aria-label={`${SHORT_CODES[code]} (${t(`common.language.${code}`)})`}
          onClick={() => void setLanguage(code)}
        >
          {SHORT_CODES[code]}
        </button>
      ))}
    </div>
  )
}
