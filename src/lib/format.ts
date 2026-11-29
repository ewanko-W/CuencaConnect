import i18n, { currentLanguage, localeFor } from '../i18n'

const formatters = new Map<string, Intl.DateTimeFormat>()

function dateTimeFormatter(): Intl.DateTimeFormat {
  const locale = localeFor(currentLanguage())
  let formatter = formatters.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })
    formatters.set(locale, formatter)
  }
  return formatter
}

/** Date and time in Philippine time, in the user's language. */
export function formatDateTime(iso: string): string {
  return dateTimeFormatter().format(new Date(iso))
}

/** "just now", "5 min ago", "3 h ago", "2 d ago" (translated). */
export function formatRelative(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return i18n.t('common.time.justNow')
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return i18n.t('common.time.minutesAgo', { count: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return i18n.t('common.time.hoursAgo', { count: hours })
  return i18n.t('common.time.daysAgo', { count: Math.round(hours / 24) })
}
