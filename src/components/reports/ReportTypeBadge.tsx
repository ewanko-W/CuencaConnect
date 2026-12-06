import { Construction, Siren } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ReportType } from '../../lib/reports/types'

/** "Emergency" or "Community Issue", with its icon and visible text. */
export function ReportTypeBadge({ type }: { type: ReportType }) {
  const { t } = useTranslation()
  const Icon = type === 'emergency' ? Siren : Construction
  return (
    <span className={`badge badge--type badge--type-${type}`}>
      <Icon size={14} aria-hidden="true" />
      {t(`reportTypes.${type}`)}
    </span>
  )
}
