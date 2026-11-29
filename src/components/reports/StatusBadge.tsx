import { useTranslation } from 'react-i18next'
import type { ReportStatus } from '../../lib/reports/types'

export function StatusBadge({ status }: { status: ReportStatus }) {
  const { t } = useTranslation()
  return <span className={`badge badge--${status}`}>{t(`status.${status}`)}</span>
}
