export type AlertLevel = 'advisory' | 'warning' | 'emergency'

export interface Alert {
  id: string
  title_en: string
  body_en: string
  /** Optional Filipino text (both or neither). */
  title_fil: string | null
  body_fil: string | null
  level: AlertLevel
  scope: 'municipality' | 'barangay'
  target_barangay_ids: number[]
  starts_at: string
  expires_at: string | null
}

/** The alert in the reader's language, falling back to English. */
export function alertText(alert: Pick<Alert, 'title_en' | 'body_en' | 'title_fil' | 'body_fil'>, language: string) {
  if (language === 'fil' && alert.title_fil && alert.body_fil) {
    return { title: alert.title_fil, body: alert.body_fil, lang: 'fil' as const }
  }
  return { title: alert.title_en, body: alert.body_en, lang: 'en' as const }
}

/** Municipality-wide alerts and alerts for one of the given barangays. */
export function isAlertForBarangays(alert: Pick<Alert, 'scope' | 'target_barangay_ids'>, barangayIds: number[]): boolean {
  return alert.scope === 'municipality' || alert.target_barangay_ids.some((id) => barangayIds.includes(id))
}

export const LEVEL_RANK: Record<AlertLevel, number> = { emergency: 0, warning: 1, advisory: 2 }

/** Most urgent first, then newest first. */
export function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort(
    (a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.starts_at.localeCompare(a.starts_at),
  )
}
