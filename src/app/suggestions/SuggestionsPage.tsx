import { MessageSquareText, Phone, Reply } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { VerificationGate } from '../../components/VerificationGate'
import { SUGGESTION_MAX, fetchMySuggestions, sendSuggestion, validateSuggestion } from '../../lib/civic/suggestions'
import { SUGGESTION_CATEGORIES, type Suggestion, type SuggestionCategory } from '../../lib/civic/types'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'

export function SuggestionStatusBadge({ status }: { status: Suggestion['status'] }) {
  const { t } = useTranslation()
  return <span className={`badge badge--suggestion-${status}`}>{t(`suggestionStatus.${status}`)}</span>
}

/** Suggestion Box: send a suggestion and read the replies to your own. */
export function SuggestionsPage() {
  const { t } = useTranslation()
  const mine = useAsyncData(fetchMySuggestions, [])
  const [sent, setSent] = useState(false)

  return (
    <section className="stack">
      <header className="stack-tight">
        <h1 className="with-icon">
          <MessageSquareText size={26} aria-hidden="true" />
          {t('resident.suggestions.title')}
        </h1>
        <p className="muted small">{t('resident.suggestions.intro')}</p>
      </header>

      <p className="alert alert--warning with-icon">
        <Phone size={18} aria-hidden="true" />
        <span>
          <Trans
            i18nKey="resident.suggestions.emergency"
            components={{ directoryLink: <Link to="/app/directory" />, reportLink: <Link to="/app/report/emergency" /> }}
          />
        </span>
      </p>

      {sent && (
        <p className="alert alert--success small" role="status">
          {t('resident.suggestions.sent')}
        </p>
      )}
      <VerificationGate feature="suggestions">
        <SuggestionForm
          onSent={() => {
            setSent(true)
            mine.reload()
          }}
        />
      </VerificationGate>

      <section className="stack" aria-labelledby="my-suggestions-title">
        <h2 id="my-suggestions-title">{t('resident.suggestions.mine')}</h2>
        {mine.loading && !mine.data && <p role="status">{t('resident.suggestions.loading')}</p>}
        {mine.error && (
          <div className="alert alert--error" role="alert">
            <p>{mine.error}</p>
            <button type="button" className="button button--small" onClick={mine.reload}>
              {t('common.tryAgain')}
            </button>
          </div>
        )}
        {mine.data && mine.data.length === 0 && <p className="muted">{t('resident.suggestions.none')}</p>}
        {mine.data && mine.data.length > 0 && (
          <ul className="list" aria-label={t('resident.suggestions.mine')}>
            {mine.data.map((s) => (
              <li key={s.id} className="card stack-tight suggestion">
                <span className="badge-row">
                  <SuggestionStatusBadge status={s.status} />
                  <span className="badge">{t(`suggestionCategory.${s.category}`)}</span>
                </span>
                <span className="muted small">{t('resident.suggestions.sentOn', { date: formatDateTime(s.created_at) })}</span>
                <p className="suggestion__message">{s.message}</p>
                {s.reply && (
                  <div className="suggestion__reply">
                    <strong className="with-icon small">
                      <Reply size={16} aria-hidden="true" />
                      {t('resident.suggestions.reply')}
                    </strong>
                    <p>{s.reply}</p>
                    {s.replied_at && (
                      <span className="muted small">{t('resident.suggestions.repliedOn', { date: formatDateTime(s.replied_at) })}</span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  )
}

function SuggestionForm({ onSent }: { onSent: () => void }) {
  const { t } = useTranslation()
  const [category, setCategory] = useState<SuggestionCategory | ''>('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateSuggestion(category, message)
    setError(problem)
    if (problem || !category) return
    setBusy(true)
    try {
      await sendSuggestion(category, message)
      setCategory('')
      setMessage('')
      onSent()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} noValidate aria-labelledby="suggestion-form-title">
      <h2 id="suggestion-form-title">{t('resident.suggestions.formTitle')}</h2>
      <label className="field">
        <span>{t('resident.suggestions.category')}</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as SuggestionCategory | '')}>
          <option value="">{t('resident.suggestions.chooseCategory')}</option>
          {SUGGESTION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`suggestionCategory.${c}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="stack-tight">
        <label className="field">
          <span>{t('resident.suggestions.message')}</span>
          <textarea
            rows={5}
            value={message}
            maxLength={SUGGESTION_MAX}
            aria-describedby="suggestion-counter"
            onChange={(e) => setMessage(e.target.value)}
          />
        </label>
        <span id="suggestion-counter" className="muted small">
          {t('resident.suggestions.counter', { length: message.trim().length, max: SUGGESTION_MAX.toLocaleString('en') })}
        </span>
      </div>
      <p className="muted small">{t('resident.suggestions.privacy')}</p>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('resident.suggestions.sending') : t('resident.suggestions.send')}
        </button>
      </div>
    </form>
  )
}
