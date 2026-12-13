import { BadgeCheck, Clock, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CommunityStatus } from '../../lib/reports/types'

const ICONS = { pending: Clock, confirmed: BadgeCheck, disputed: TriangleAlert }

/** Shows the community verification result; "pending" is hidden unless asked for. */
export function CommunityBadge({ status, showPending = false }: { status: CommunityStatus; showPending?: boolean }) {
  const { t } = useTranslation()
  if (status === 'pending' && !showPending) return null
  const Icon = ICONS[status]
  return (
    <span className={`badge with-icon badge--community-${status}`} title={t('community.tooltip')}>
      <Icon size={14} aria-hidden="true" />
      {t(`community.${status}`)}
    </span>
  )
}

/** Explains why a disputed critical report is still shown. */
export function DisputedCriticalNote() {
  const { t } = useTranslation()
  return (
    <p className="alert alert--warning small" role="note">
      {t('community.disputedCriticalNote')}
    </p>
  )
}
