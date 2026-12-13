import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { SuggestionStatusBadge } from '../../app/suggestions/SuggestionsPage'
import { fetchAllSuggestions, replyToSuggestion, validateReply } from '../../lib/civic/suggestions'
import {
  SUGGESTION_CATEGORIES,
  SUGGESTION_STATUSES,
  type Suggestion,
  type SuggestionCategory,
  type SuggestionStatus,
} from '../../lib/civic/types'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'

/** /admin/suggestions: the inbox, filtered by status and category, with replies. */
export function AdminSuggestionsPage() {
  const { t } = useTranslation()
  const suggestions = useAsyncData(fetchAllSuggestions, [])
  const [status, setStatus] = useState<SuggestionStatus | 'all'>('all')
  const [category, setCategory] = useState<SuggestionCategory | 'all'>('all')
  const shown = (suggestions.data ?? []).filter(
    (s) => (status === 'all' || s.status === status) && (category === 'all' || s.category === category),
  )

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.suggestions.title')}</h1>
        <p className="muted">{t('admin.suggestions.intro')}</p>
      </header>
      <div className="filter-bar">
        <label className="field">
          <span>{t('admin.suggestions.status')}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as SuggestionStatus | 'all')}>
            <option value="all">{t('admin.suggestions.all')}</option>
            {SUGGESTION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`suggestionStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('admin.suggestions.category')}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value as SuggestionCategory | 'all')}>
            <option value="all">{t('admin.suggestions.all')}</option>
            {SUGGESTION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`suggestionCategory.${c}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {suggestions.error && (
        <p className="alert alert--error" role="alert">
          {suggestions.error}
        </p>
      )}
      {suggestions.data && shown.length === 0 && <p className="muted">{t('admin.suggestions.none')}</p>}
      <ul className="list" aria-label={t('admin.suggestions.listLabel')}>
        {shown.map((s) => (
          <SuggestionItem key={`${s.id}-${s.status}-${s.reply ?? ''}`} suggestion={s} onSaved={suggestions.reload} />
        ))}
      </ul>
    </section>
  )
}

function SuggestionItem({ suggestion, onSaved }: { suggestion: Suggestion; onSaved: () => void }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState<SuggestionStatus>(suggestion.status)
  const [reply, setReply] = useState(suggestion.reply ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const replyId = `reply-${suggestion.id}`

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateReply(status, reply)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      await replyToSuggestion(suggestion.id, status, reply)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.suggestions.notSaved'))
      setBusy(false)
    }
  }

  return (
    <li className="card stack-tight suggestion">
      <span className="badge-row">
        <SuggestionStatusBadge status={suggestion.status} />
        <span className="badge">{t(`suggestionCategory.${suggestion.category}`)}</span>
      </span>
      <span className="muted small">
        {t('admin.suggestions.from', { barangay: suggestion.barangay?.name ?? t('admin.suggestions.noBarangay') })} ·{' '}
        {formatDateTime(suggestion.created_at)}
      </span>
      <p className="suggestion__message">{suggestion.message}</p>
      <form className="stack-tight" onSubmit={submit} noValidate aria-label={t('admin.suggestions.replyFormLabel')}>
        <label className="field">
          <span>{t('admin.suggestions.status')}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as SuggestionStatus)}>
            {SUGGESTION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`suggestionStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field" htmlFor={replyId}>
          <span>{t('admin.suggestions.reply')}</span>
          <textarea id={replyId} rows={3} value={reply} maxLength={2000} onChange={(e) => setReply(e.target.value)} />
        </label>
        {error && (
          <p className="alert alert--error small" role="alert">
            {error}
          </p>
        )}
        <div className="button-row">
          <button type="submit" className="button button--small button--primary" disabled={busy}>
            {busy ? t('admin.suggestions.saving') : t('admin.suggestions.save')}
          </button>
        </div>
      </form>
    </li>
  )
}
