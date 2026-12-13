import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PollPhaseBadge } from '../../components/civic/PollPhaseBadge'
import { fetchPolls, pollPhase } from '../../lib/civic/polls'
import { POLL_PHASES, type PollPhase } from '../../lib/civic/types'
import { useAsyncData } from '../../lib/useAsyncData'
import { PollDates } from '../../app/polls/PollsPage'

type Publication = 'all' | 'published' | 'draft'

/** Every poll (admins see drafts too), filtered by phase and publication. */
export function AdminPollsPage() {
  const { t } = useTranslation()
  const polls = useAsyncData(fetchPolls, [])
  const [phase, setPhase] = useState<PollPhase | 'all'>('all')
  const [publication, setPublication] = useState<Publication>('all')
  const shown = (polls.data ?? []).filter(
    (p) =>
      (phase === 'all' || pollPhase(p) === phase) &&
      (publication === 'all' || (publication === 'published') === p.is_published),
  )

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.polls.title')}</h1>
        <p className="muted">{t('admin.polls.intro')}</p>
      </header>
      <div className="button-row">
        <Link to="/admin/polls/new" className="button button--primary with-icon">
          <Plus size={18} aria-hidden="true" />
          {t('admin.polls.newPoll')}
        </Link>
      </div>
      <div className="filter-bar">
        <label className="field">
          <span>{t('admin.polls.phase')}</span>
          <select value={phase} onChange={(e) => setPhase(e.target.value as PollPhase | 'all')}>
            <option value="all">{t('admin.polls.all')}</option>
            {POLL_PHASES.map((p) => (
              <option key={p} value={p}>
                {t(`pollPhase.${p}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented-toggle" role="group" aria-label={t('admin.polls.publicationFilter')}>
          {(['all', 'published', 'draft'] as const).map((p) => (
            <button key={p} type="button" aria-pressed={publication === p} onClick={() => setPublication(p)}>
              {t(`admin.projects.publication.${p}`)}
            </button>
          ))}
        </div>
      </div>
      {polls.error && (
        <p className="alert alert--error" role="alert">
          {polls.error}
        </p>
      )}
      {polls.data && shown.length === 0 && <p className="muted">{t('admin.polls.none')}</p>}
      <ul className="list" aria-label={t('admin.polls.listLabel')}>
        {shown.map((p) => (
          <li key={p.id} className="card list__item">
            <span className="stack-tight">
              <span className="badge-row">
                <PollPhaseBadge phase={pollPhase(p)} />
                {!p.is_published && <span className="badge badge--status-draft">{t('admin.projects.publication.draft')}</span>}
              </span>
              <strong>{p.question}</strong>
              <PollDates poll={p} />
              <span className="muted small">{t('admin.polls.voteCount', { count: p.vote_count ?? 0 })}</span>
            </span>
            <Link
              to={`/admin/polls/${p.id}`}
              className="button button--small with-icon"
              aria-label={t('admin.polls.editLabel', { question: p.question })}
            >
              <Pencil size={16} aria-hidden="true" />
              {t('admin.polls.open')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
