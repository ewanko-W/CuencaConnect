import { useTranslation } from 'react-i18next'
import type { RouteStatus } from '../../lib/reports/types'

/** One office's status on a report. */
export function RouteStatusBadge({ status }: { status: RouteStatus }) {
  const { t } = useTranslation()
  return <span className={`badge badge--route-${status}`}>{t(`routeStatus.${status}`)}</span>
}
