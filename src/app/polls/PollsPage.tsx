import { CircleCheck, Vote } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PollPhaseBadge } from '../../components/civic/PollPhaseBadge'
import { pollPhase } from '../../lib/civic/polls'
import type { PollSummary } from '../../lib/civic/types'
import { fetchPolls } from '../../lib/civic/polls'
import { formatDateTime } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

/** "Opens …", "Closes …", or "Closed …" for a poll. */
export function PollDates({ poll }: { poll: PollSummary }) {
  const { t } = useTranslation()
  const phase = pollPhase(poll)
  const key = phase === 'upcoming' ? 'opens' : phase === 'open' ? 'closes' : 'closed'
  const date = formatDateTime(phase === 'upcoming' ? poll.opens_at : poll.closes_at)
  return <span className="muted small">{t(`resident.polls.${key}`, { date })}</span>
}

/** Published polls for the resident's barangay (RLS decides): open first. */
export function PollsPage() {
  const { t } = useTranslation()
  const polls = useAsyncData(fetchPolls, [])

  return (
    <section className="stack">
      <header className="stack-tight">
        <h1 className="with-icon">
          <Vote size={26} aria-hidden="true" />
          {t('resident.polls.title')}
        </h1>
        <p className="muted small">{t('resident.polls.intro')}</p>
      </header>
      {polls.loading && !polls.data && <p role="status">{t('resident.polls.loading')}</p>}
      {polls.error && (
        <div className="alert alert--error" role="alert">
          <p>{polls.error}</p>
          <button type="button" className="button button--small" onClick={polls.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {polls.data && polls.data.length === 0 && <p className="card muted">{t('resident.polls.none')}</p>}
      {polls.data && polls.data.length > 0 && (
        <ul className="list" aria-label={t('resident.polls.listLabel')}>
          {polls.data.map((poll) => (
            <li key={poll.id}>
              <Link to={`/app/polls/${poll.id}`} className="card list__item--link poll-card">
                <span className="badge-row">
                  <PollPhaseBadge phase={pollPhase(poll)} />
                  {poll.my_option_id && (
                    <span className="badge badge--following with-icon">
                      <CircleCheck size={14} aria-hidden="true" />
                      {t('resident.polls.youVoted')}
                    </span>
                  )}
                </span>
                <strong className="poll-card__question">{poll.question}</strong>
                <PollDates poll={poll} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{t('resident.polls.sampleNote')}</p>
    </section>
  )
}
