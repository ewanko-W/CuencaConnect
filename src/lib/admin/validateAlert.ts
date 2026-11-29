import i18n from '../../i18n'
import type { AlertInput } from './types'

/** UX validation; the alerts table constraints enforce the same rules. */
export function validateAlert(input: AlertInput): string | null {
  if (input.title.trim().length < 3) return i18n.t('admin.alerts.errors.title')
  if (input.body.trim().length < 3) return i18n.t('admin.alerts.errors.body')
  if (input.scope === 'barangay' && input.targetBarangayIds.length === 0) return i18n.t('admin.alerts.errors.barangays')
  return null
}
