import { ArrowLeft, Lock } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { PollPhaseBadge } from '../../components/civic/PollPhaseBadge'
import { PollResults } from '../../components/civic/PollResults'
import { VerificationGate } from '../../components/VerificationGate'
import { useAuth } from '../../lib/auth/AuthContext'
import { canSeeResults, fetchPoll, fetchResults, pollPhase, vote } from '../../lib/civic/polls'
import type { PollDetail } from '../../lib/civic/types'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { PollDates } from './PollsPage'

export function PollDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data, error, loading, reload } = useAsyncData(() => fetchPoll(id), [id])
  const [justVoted, setJustVoted] = useState(false)

  return (
    <section className="stack">
      <Link to="/app/polls" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('resident.polls.back')}
      </Link>
      {loading && !data && <p role="status">{t('resident.polls.loadingOne')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!loading && !error && !data && <p className="card">{t('resident.polls.notFound')}</p>}
      {data && (
        <>
          <header className="stack-tight">
            <p className="badge-row">
              <PollPhaseBadge phase={pollPhase(data)} />
            </p>
            <h1>{data.question}</h1>
            <PollDates poll={data} />
            {data.description && <p>{data.description}</p>}
          </header>
          {justVoted && (
            <p className="alert alert--success small" role="status">
              {t('resident.polls.voted')}
            </p>
          )}
          <PollBody
            key={`${data.id}-${data.my_option_id ?? 'none'}`}
            poll={data}
            onVoted={() => {
              setJustVoted(true)
              reload()
            }}
          />
        </>
      )}
      <p className="muted small">{t('resident.polls.sampleNote')}</p>
    </section>
  )
}

function PollBody({ poll, onVoted }: { poll: PollDetail; onVoted: () => void }) {
  const { t } = useTranslation()
  const phase = pollPhase(poll)
  const showResults = canSeeResults(poll, false)

  return (
    <>
      {phase === 'upcoming' && <p className="card muted">{t('resident.polls.notOpenYet')}</p>}
      {phase === 'open' && poll.my_option_id === null && (
        <VerificationGate feature="polls">
          <VoteForm poll={poll} onVoted={onVoted} />
        </VerificationGate>
      )}
      {showResults ? (
        <ResultsCard poll={poll} />
      ) : (
        phase === 'open' && (
          <p className="muted small with-icon">
            <Lock size={16} aria-hidden="true" />
            {t('resident.polls.resultsHidden')}
          </p>
        )
      )}
    </>
  )
}

function VoteForm({ poll, onVoted }: { poll: PollDetail; onVoted: () => void }) {
  const { t } = useTranslation()
  const [choice, setChoice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const option = poll.options.find((o) => o.id === choice)
    if (!option) {
      setError(t('resident.polls.chooseFirst'))
      return
    }
    if (!window.confirm(t('resident.polls.confirmVote', { option: option.label }))) return
    setBusy(true)
    setError(null)
    try {
      await vote(poll.id, option.id)
      onVoted()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <fieldset className="stack-tight poll-options" disabled={busy}>
        <legend>{t('resident.polls.chooseOne')}</legend>
        {poll.options.map((o) => (
          <label key={o.id} className="radio-option">
            <input type="radio" name="poll-option" value={o.id} checked={choice === o.id} onChange={() => setChoice(o.id)} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted small">{t('resident.polls.secretNote')}</p>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('resident.polls.submitting') : t('resident.polls.submit')}
        </button>
      </div>
    </form>
  )
}

function ResultsCard({ poll }: { poll: PollDetail }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const results = useAsyncData(() => fetchResults(poll.id), [poll.id, poll.my_option_id, profile?.id])
  return (
    <section className="card stack" aria-labelledby="results-title">
      <h2 id="results-title">{pollPhase(poll) === 'closed' ? t('resident.polls.finalResults') : t('resident.polls.currentResults')}</h2>
      {results.loading && !results.data && <p role="status">{t('resident.polls.loadingResults')}</p>}
      {results.error && (
        <p className="alert alert--error small" role="alert">
          {results.error}
        </p>
      )}
      {results.data && <PollResults results={results.data} myOptionId={poll.my_option_id} />}
    </section>
  )
}
