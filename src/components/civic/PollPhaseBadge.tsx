import { CalendarClock, CircleDot, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PollPhase } from '../../lib/civic/types'

const ICONS = { open: CircleDot, upcoming: CalendarClock, closed: Lock }

export function PollPhaseBadge({ phase }: { phase: PollPhase }) {
  const { t } = useTranslation()
  const Icon = ICONS[phase]
  return (
    <span className={`badge badge--poll-${phase} with-icon`}>
      <Icon size={14} aria-hidden="true" />
      {t(`pollPhase.${phase}`)}
    </span>
  )
}
