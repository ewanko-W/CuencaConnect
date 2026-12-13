import { Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * Tells residents who can see that they sent a report: never other
 * residents or responding offices, only the municipal administrator.
 * The database enforces this (reports.reporter_id is not selectable;
 * admins read the name through admin_report_reporter).
 */
export function ReporterPrivacyNote() {
  const { t } = useTranslation()
  return (
    <p className="privacy-note small">
      <Lock size={16} aria-hidden="true" />
      <span>{t('resident.reporterPrivacy')}</span>
    </p>
  )
}
