import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import en from './locales/en.json'
import fil from './locales/fil.json'

/**
 * English and Filipino UI text. All UI strings live in locales/en.json and
 * locales/fil.json (CLAUDE.md); user-submitted content is never translated.
 *
 * Language order: the user's choice saved in this browser (cc.lang), then the
 * browser language, then English. Once signed in, profiles.language wins
 * (see LanguageSync).
 */
export const SUPPORTED_LANGUAGES = ['en', 'fil'] as const
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number]
export const LANGUAGE_STORAGE_KEY = 'cc.lang'

/** Maps browser codes (tl, fil-PH, en-US, ...) to the two app languages. */
export function normalizeLanguage(code?: string | null): AppLanguage {
  const value = (code ?? '').toLowerCase()
  if (value === 'fil' || value.startsWith('fil-') || value === 'tl' || value.startsWith('tl-')) return 'fil'
  return 'en'
}

/** BCP 47 locale for dates and numbers. */
export function localeFor(language: string): string {
  return normalizeLanguage(language) === 'fil' ? 'fil-PH' : 'en-PH'
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, fil: { translation: fil } },
    supportedLngs: [...SUPPORTED_LANGUAGES],
    fallbackLng: 'en',
    initAsync: false,
    interpolation: { escapeValue: false }, // React escapes output
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ['localStorage'],
      convertDetectedLanguage: (lng: string) => normalizeLanguage(lng),
    },
  })

function syncHtmlLang(lng: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = normalizeLanguage(lng)
}
syncHtmlLang(i18n.language)
i18n.on('languageChanged', syncHtmlLang)

export function currentLanguage(): AppLanguage {
  return normalizeLanguage(i18n.resolvedLanguage ?? i18n.language)
}

export default i18n
