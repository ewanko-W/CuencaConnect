import { CalendarClock, CircleCheck, Hammer, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ProjectStatus } from '../../lib/civic/types'

const ICONS = { planned: CalendarClock, ongoing: Hammer, delayed: TriangleAlert, completed: CircleCheck }

/** The project status as text with a matching icon (colour is never the only cue). */
export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const { t } = useTranslation()
  const Icon = ICONS[status]
  return (
    <span className={`badge badge--project-${status} with-icon`}>
      <Icon size={14} aria-hidden="true" />
      {t(`projectStatus.${status}`)}
    </span>
  )
}
