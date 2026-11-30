import i18n from '../../i18n'
import type { AlertInput } from './types'

/** UX validation; the alerts table constraints enforce the same rules. */
export function validateAlert(input: AlertInput): string | null {
  if (input.titleEn.trim().length < 3) return i18n.t('admin.alerts.errors.title')
  if (input.bodyEn.trim().length < 3) return i18n.t('admin.alerts.errors.body')
  const titleFil = input.titleFil.trim()
  const bodyFil = input.bodyFil.trim()
  if (Boolean(titleFil) !== Boolean(bodyFil)) return i18n.t('admin.alerts.errors.filBoth')
  if (titleFil && titleFil.length < 3) return i18n.t('admin.alerts.errors.titleFil')
  if (bodyFil && bodyFil.length < 3) return i18n.t('admin.alerts.errors.bodyFil')
  if (input.scope === 'barangay' && input.targetBarangayIds.length === 0) return i18n.t('admin.alerts.errors.barangays')
  return null
}
