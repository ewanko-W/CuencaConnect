import { useTranslation } from 'react-i18next'
import type { Severity } from '../../lib/admin/types'

export function SeverityBadge({ severity }: { severity: Severity | null }) {
  const { t } = useTranslation()
  if (!severity) return <span className="badge">{t('priority.notTriaged')}</span>
  return <span className={`badge badge--sev-${severity}`}>{t(`priority.${severity}`)}</span>
}
