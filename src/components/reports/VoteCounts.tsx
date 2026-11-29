import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** Confirm/Dispute counts with icons and readable text for screen readers. */
export function VoteCounts({
  confirms,
  disputes,
  compact = false,
}: {
  confirms: number
  disputes: number
  compact?: boolean
}) {
  const { t } = useTranslation()
  const confirmed = t('votes.confirmed', { count: confirms })
  const disputed = t('votes.disputed', { count: disputes })
  return (
    <span className="vote-counts">
      <span className="with-icon" title={confirmed}>
        <ThumbsUp size={14} aria-hidden="true" />
        {compact ? <span aria-label={confirmed}>{confirms}</span> : confirmed}
      </span>
      <span className="with-icon" title={disputed}>
        <ThumbsDown size={14} aria-hidden="true" />
        {compact ? <span aria-label={disputed}>{disputes}</span> : disputed}
      </span>
    </span>
  )
}
