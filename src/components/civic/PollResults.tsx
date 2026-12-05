import { useTranslation } from 'react-i18next'
import { percentages } from '../../lib/civic/polls'
import type { PollResult } from '../../lib/civic/types'

/** Totals per option as bars, each with its count and percentage in text. */
export function PollResults({ results, myOptionId = null }: { results: PollResult[]; myOptionId?: string | null }) {
  const { t } = useTranslation()
  const shares = percentages(results.map((r) => r.votes))
  const total = results[0]?.total ?? 0
  return (
    <div className="stack-tight">
      <ul className="poll-results" aria-label={t('resident.polls.resultsLabel')}>
        {results.map((r, index) => (
          <li key={r.option_id} className="poll-result">
            <span className="poll-result__label">
              <strong>{r.label}</strong>
              {r.option_id === myOptionId && <span className="badge badge--following">{t('resident.polls.yourChoice')}</span>}
            </span>
            <span className="poll-result__bar" aria-hidden="true">
              <span style={{ width: `${shares[index]}%` }} />
            </span>
            <span className="muted small">{t('resident.polls.optionVotes', { count: r.votes, percent: shares[index] })}</span>
          </li>
        ))}
      </ul>
      <p className="small">{t('resident.polls.totalVotes', { count: total })}</p>
    </div>
  )
}
