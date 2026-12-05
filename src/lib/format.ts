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

/**
 * The day (and, for non-sensitive reports, the hour) a report was made, in
 * Philippine time, e.g. "Nov 30, 2026, around 3 PM" or "Nov 30, 2026".
 */
export function formatReportedDay(date: string, hour: number | null): string {
  const locale = localeFor(currentLanguage())
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Manila' }).format(
    new Date(`${date}T12:00:00+08:00`),
  )
  if (hour === null) return day
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'Asia/Manila' }).format(
    new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+08:00`),
  )
  return i18n.t('resident.map.around', { day, time })
}

/** Pesos, e.g. "₱1,500.00"; '' when there is no amount. */
export function formatPeso(amount: number | string | null): string {
  if (amount === null || amount === '') return ''
  const value = Number(amount)
  if (!Number.isFinite(value)) return ''
  return new Intl.NumberFormat(localeFor(currentLanguage()), { style: 'currency', currency: 'PHP' }).format(value)
}

/** A calendar date ("2026-12-05") in the user's language, e.g. "Dec 5, 2026". */
export function formatDate(date: string): string {
  return new Intl.DateTimeFormat(localeFor(currentLanguage()), { dateStyle: 'medium', timeZone: 'Asia/Manila' }).format(
    new Date(`${date}T12:00:00+08:00`),
  )
}
