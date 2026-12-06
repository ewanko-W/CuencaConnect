import { TriangleExclamationPoint } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { EmergencyHotlines } from './EmergencyHotlines'

/**
 * Shown when triage marked a Community Issue report critical (for example,
 * a live wire): the resident is told to call a hotline now. The report
 * itself already reaches every admin as a critical report.
 */
export function UrgentReportAdvice() {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <section className="card stack urgent-advice" role="alert" aria-labelledby={titleId}>
      <h2 id={titleId} className="with-icon">
        <TriangleExclamationPoint size={22} aria-hidden="true" />
        <span>{t('resident.report.urgent.title')}</span>
      </h2>
      <p>{t('resident.report.urgent.body')}</p>
      <EmergencyHotlines />
    </section>
  )
}
