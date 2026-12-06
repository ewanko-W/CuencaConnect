import { useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { translateServerError } from '../../lib/serverErrors'
import { SeverityBadge } from '../../components/admin/SeverityBadge'
import { CategoryPicker } from '../../components/reports/CategoryPicker'
import {
  addKeyword,
  deleteKeyword,
  fetchKeywords,
  fetchThresholds,
  previewTriage,
  updateKeyword,
  updateThresholds,
} from '../../lib/admin/api'
import {
  SEVERITIES,
  type CommunityThresholds,
  type Keyword,
  type KeywordLang,
  type Severity,
  type TriagePreview,
} from '../../lib/admin/types'
import { REPORT_CATEGORIES, type ReportCategory } from '../../lib/reports/types'
import { useAsyncData } from '../../lib/useAsyncData'

export function KeywordsPage() {
  const { t } = useTranslation()
  const keywords = useAsyncData(fetchKeywords, [])
  const [lang, setLang] = useState<KeywordLang>('fil')
  const [error, setError] = useState<string | null>(null)

  const list = (keywords.data ?? []).filter((k) => k.lang === lang)
  const counts = { en: 0, fil: 0 }
  for (const k of keywords.data ?? []) counts[k.lang] += 1

  async function run(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
      keywords.reload()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.notSaved'))
    }
  }

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.keywords.title')}</h1>
        <p className="muted">{t('admin.keywords.intro')}</p>
      </header>

      <div className="two-column two-column--wide-left">
        <section className="stack">
          <div className="tabs" role="tablist" aria-label={t('admin.keywords.languageTabs')}>
            {(['fil', 'en'] as KeywordLang[]).map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                id={`tab-${l}`}
                aria-selected={lang === l}
                aria-controls="keyword-panel"
                className="tabs__tab"
                onClick={() => setLang(l)}
              >
                {t(`admin.keywords.lang.${l}`)} ({counts[l]})
              </button>
            ))}
          </div>

          <div id="keyword-panel" role="tabpanel" aria-labelledby={`tab-${lang}`} className="stack">
            <AddKeywordForm lang={lang} onAdd={(input) => run(() => addKeyword(input))} />
            {error && (
              <p className="alert alert--error small" role="alert">
                {error}
              </p>
            )}
            <div className="table-wrap">
              <table className="data-table" aria-label={t('admin.keywords.tableLabel', { language: t(`admin.keywords.lang.${lang}`) })}>
                <thead>
                  <tr>
                    <th scope="col">{t('admin.keywords.term')}</th>
                    <th scope="col">{t('admin.keywords.priority')}</th>
                    <th scope="col">{t('admin.keywords.categoryHint')}</th>
                    <th scope="col">{t('admin.keywords.active')}</th>
                    <th scope="col">
                      <span className="visually-hidden">{t('admin.keywords.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((k) => (
                    <KeywordRow key={k.id} keyword={k} onChange={run} />
                  ))}
                  {!keywords.loading && list.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted">
                        {t('admin.keywords.empty', { language: t(`admin.keywords.lang.${lang}`) })}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <div className="stack">
          <TriageTester />
          <ThresholdsCard />
        </div>
      </div>
    </section>
  )
}

function KeywordRow({ keyword: k, onChange }: { keyword: Keyword; onChange: (action: () => Promise<void>) => Promise<void> }) {
  const { t } = useTranslation()
  return (
    <tr className={k.is_active ? undefined : 'is-muted'}>
      <th scope="row" className="term">
        {k.term}
      </th>
      <td>
        <select
          aria-label={t('admin.keywords.priorityFor', { term: k.term })}
          value={k.severity}
          onChange={(e) => void onChange(() => updateKeyword(k.id, { severity: e.target.value as Severity }))}
        >
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {t(`priority.${s}`)}
            </option>
          ))}
        </select>
      </td>
      <td>
        <select
          aria-label={t('admin.keywords.categoryFor', { term: k.term })}
          value={k.category ?? ''}
          onChange={(e) =>
            void onChange(() => updateKeyword(k.id, { category: (e.target.value || null) as ReportCategory | null }))
          }
        >
          <option value="">{t('common.none')}</option>
          {REPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`categories.${c}`)}
            </option>
          ))}
        </select>
      </td>
      <td>
        <input
          type="checkbox"
          aria-label={t('admin.keywords.isActive', { term: k.term })}
          checked={k.is_active}
          onChange={(e) => void onChange(() => updateKeyword(k.id, { is_active: e.target.checked }))}
        />
      </td>
      <td>
        <button
          type="button"
          className="button button--small button--danger"
          aria-label={t('admin.keywords.deleteTerm', { term: k.term })}
          onClick={() => {
            if (window.confirm(t('admin.keywords.deleteConfirm', { term: k.term }))) void onChange(() => deleteKeyword(k.id))
          }}
        >
          {t('common.delete')}
        </button>
      </td>
    </tr>
  )
}

export function AddKeywordForm({
  lang,
  onAdd,
}: {
  lang: KeywordLang
  onAdd: (input: { term: string; lang: KeywordLang; category: ReportCategory | null; severity: Severity }) => Promise<void>
}) {
  const { t } = useTranslation()
  const language = t(`admin.keywords.lang.${lang}`)
  const [term, setTerm] = useState('')
  const [severity, setSeverity] = useState<Severity>('high')
  const [category, setCategory] = useState<ReportCategory | ''>('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (term.trim().length < 2) return
    await onAdd({ term: term.trim().toLowerCase(), lang, category: category || null, severity })
    setTerm('')
  }

  return (
    <form className="card inline-form" onSubmit={submit} aria-label={t('admin.keywords.addLabel', { language })}>
      <label className="field field--inline field--grow">
        <span>{t('admin.keywords.newTerm', { language })}</span>
        <input value={term} maxLength={60} onChange={(e) => setTerm(e.target.value)} placeholder={lang === 'fil' ? t('admin.keywords.placeholderFil') : t('admin.keywords.placeholderEn')} />
      </label>
      <label className="field field--inline">
        <span>{t('admin.keywords.priority')}</span>
        <select value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {t(`priority.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field field--inline">
        <span>{t('admin.keywords.categoryHint')}</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as ReportCategory | '')}>
          <option value="">{t('common.none')}</option>
          {REPORT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`categories.${c}`)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="button button--primary" disabled={term.trim().length < 2}>
        {t('common.add')}
      </button>
    </form>
  )
}

function TriageTester() {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [categories, setCategories] = useState<ReportCategory[]>(['other_emergency'])
  const [result, setResult] = useState<TriagePreview | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    try {
      setResult(await previewTriage(text, categories))
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.tester.failed'))
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="tester-title">
      <h2 id="tester-title">{t('admin.tester.title')}</h2>
      <label className="field">
        <span>{t('admin.tester.sample')}</span>
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('admin.tester.samplePlaceholder')} />
      </label>
      <CategoryPicker legend={t('admin.tester.categories')} value={categories} onChange={setCategories} />
      <button type="submit" className="button" disabled={!text.trim() || categories.length === 0}>
        {t('admin.tester.preview')}
      </button>
      {error && <p className="alert alert--error small">{error}</p>}
      {result && (
        <dl className="details" aria-label={t('admin.tester.resultLabel')}>
          <dt>{t('admin.tester.priority')}</dt>
          <dd>
            <SeverityBadge severity={result.severity} />
          </dd>
          <dt>{t('admin.tester.matched')}</dt>
          <dd>{result.matched_keywords.length ? result.matched_keywords.join(', ') : t('admin.tester.noKeywords')}</dd>
          <dt>{t('admin.tester.suggestedOffices')}</dt>
          <dd>{result.suggested_office_names.length ? result.suggested_office_names.join(', ') : t('common.none')}</dd>
        </dl>
      )}
    </form>
  )
}

export function ThresholdsCard() {
  const { t } = useTranslation()
  const current = useAsyncData(fetchThresholds, [])
  return current.data ? (
    <ThresholdsForm key={current.data.updated_at} initial={current.data} onSaved={current.reload} />
  ) : (
    <section className="card">
      <h2>{t('admin.thresholds.title')}</h2>
      <p className="muted small">{current.error ?? t('common.loading')}</p>
    </section>
  )
}

function ThresholdsForm({ initial, onSaved }: { initial: CommunityThresholds; onSaved: () => void }) {
  const { t } = useTranslation()
  const [values, setValues] = useState({
    min_confirms: initial.min_confirms,
    min_disputes: initial.min_disputes,
    dominance_ratio: Number(initial.dominance_ratio),
    similar_radius_m: initial.similar_radius_m ?? 150,
    similar_window_hours: initial.similar_window_hours ?? 24,
  })
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      await updateThresholds(values)
      setMessage({ kind: 'success', text: t('admin.thresholds.saved') })
      onSaved()
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? translateServerError(err.message) : t('common.notSaved') })
    } finally {
      setBusy(false)
    }
  }

  const number = (key: keyof typeof values, label: string, min: number, max: number, step = 1) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={values[key]}
        onChange={(e) => setValues((v) => ({ ...v, [key]: Number(e.target.value) }))}
        required
      />
    </label>
  )

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="thresholds-title">
      <h2 id="thresholds-title">{t('admin.thresholds.title')}</h2>
      <p className="muted small">
        <Trans
          i18nKey="admin.thresholds.explain"
          values={{ minConfirms: values.min_confirms, minDisputes: values.min_disputes, ratio: values.dominance_ratio }}
          components={{ strong: <strong /> }}
        />
      </p>
      <div className="inline-form">
        {number('min_confirms', t('admin.thresholds.confirms'), 1, 100)}
        {number('min_disputes', t('admin.thresholds.disputes'), 1, 100)}
        {number('dominance_ratio', t('admin.thresholds.ratio'), 1, 10, 0.5)}
      </div>
      <p className="muted small">{t('admin.thresholds.similarExplain')}</p>
      <div className="inline-form">
        {number('similar_radius_m', t('admin.thresholds.similarRadius'), 50, 1000, 10)}
        {number('similar_window_hours', t('admin.thresholds.similarWindow'), 1, 72)}
      </div>
      {message && (
        <p className={`alert alert--${message.kind} small`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      <button type="submit" className="button button--primary" disabled={busy}>
        {busy ? t('common.saving') : t('admin.thresholds.save')}
      </button>
    </form>
  )
}
