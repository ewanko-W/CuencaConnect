import { ChevronRight, Clock, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchCharterOffices, formatFee, searchServices } from '../../lib/civic/services'
import { useAsyncData } from '../../lib/useAsyncData'

/** Waits until the user stops typing before searching. */
function useDebounced(value: string, delay = 300): string {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return debounced
}

/** Citizen's Charter: searchable list of published services of every office. */
export function ServicesPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const officeParam = Number(params.get('office'))
  const officeId = Number.isInteger(officeParam) && officeParam > 0 ? officeParam : null
  const [query, setQuery] = useState(params.get('q') ?? '')
  const debounced = useDebounced(query)
  const offices = useAsyncData(fetchCharterOffices, [])
  const results = useAsyncData(() => searchServices(debounced, officeId), [debounced, officeId])

  function setOffice(value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set('office', value)
    else next.delete('office')
    setParams(next, { replace: true })
  }

  return (
    <section className="stack">
      <h1>{t('resident.services.title')}</h1>
      <p className="muted small">{t('resident.services.intro')}</p>

      <div className="filter-bar" role="search">
        <label className="field field--grow">
          <span>{t('resident.services.searchLabel')}</span>
          <span className="search-input">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={t('resident.services.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
        </label>
        <label className="field">
          <span>{t('resident.services.officeLabel')}</span>
          <select value={officeId ?? ''} onChange={(e) => setOffice(e.target.value)}>
            <option value="">{t('resident.services.allOffices')}</option>
            {(offices.data ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {results.loading && !results.data && <p role="status">{t('resident.services.loading')}</p>}
      {results.error && (
        <div className="alert alert--error" role="alert">
          <p>{results.error}</p>
          <button type="button" className="button button--small" onClick={results.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {results.data && results.data.length === 0 && <p className="muted">{t('resident.services.none')}</p>}
      {results.data && results.data.length > 0 && (
        <ul className="list" aria-label={t('resident.services.resultsLabel')}>
          {results.data.map((s) => (
            <li key={s.id}>
              <Link to={`/app/services/${s.id}`} className="card list__item list__item--link">
                <span className="stack-tight">
                  <strong>{s.name}</strong>
                  <span className="muted small">{s.office_name}</span>
                  <span className="small service-meta">
                    {formatFee(s.fee_amount) && (
                      <span>
                        {t('resident.services.fee')}: {formatFee(s.fee_amount)}
                      </span>
                    )}
                    {s.processing_time && (
                      <span className="with-icon">
                        <Clock size={14} aria-hidden="true" />
                        {s.processing_time}
                      </span>
                    )}
                  </span>
                </span>
                <ChevronRight size={20} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{t('resident.services.sampleNote')}</p>
    </section>
  )
}
