import { TriangleAlert } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { CategoryList } from '../components/icons/CategoryLabel'
import { RouteStatusBadge } from '../components/reports/RouteStatusBadge'
import { formatRelative } from '../lib/format'
import { fetchOfficeCounts, fetchOfficeReports, subscribeToRoutes } from '../lib/office/api'
import { officeFiltersFromSearch, officeFiltersToSearch } from '../lib/office/filters'
import { DEFAULT_OFFICE_FILTERS, type OfficeFilters } from '../lib/office/types'
import { REPORT_CATEGORIES, ROUTE_STATUSES } from '../lib/reports/types'
import { useAsyncData } from '../lib/useAsyncData'

/** /office: the reports routed to the signed-in office, with counts and filters. */
export function OfficeDashboardPage() {
  const { t } = useTranslation()
  const [search, setSearch] = useSearchParams()
  const filters = useMemo(() => officeFiltersFromSearch(search), [search])
  const filterKey = search.toString()
  const counts = useAsyncData(fetchOfficeCounts, [])
  const reports = useAsyncData(() => fetchOfficeReports(filters), [filterKey])

  const { reload: reloadReports } = reports
  const { reload: reloadCounts } = counts
  useEffect(
    () =>
      subscribeToRoutes(() => {
        reloadReports()
        reloadCounts()
      }),
    [reloadReports, reloadCounts],
  )

  function change(next: OfficeFilters) {
    setSearch(officeFiltersToSearch(next), { replace: true })
  }
  const set = <K extends keyof OfficeFilters>(key: K, value: OfficeFilters[K]) => change({ ...filters, [key]: value })
  const list = reports.data ?? []

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('office.home.title')}</h1>
        <p className="muted">{t('office.home.intro')}</p>
      </header>

      <ul className="count-cards" aria-label={t('office.counts.label')}>
        {ROUTE_STATUSES.map((status) => {
          const count = counts.data?.[status] ?? 0
          const active = filters.status === status
          return (
            <li key={status}>
              <button
                type="button"
                className={`count-card${active ? ' count-card--active' : ''}`}
                aria-pressed={active}
                aria-label={t('office.counts.showOnly', { status: t(`routeStatus.${status}`), count })}
                onClick={() => set('status', active ? '' : status)}
              >
                <span className="count-card__number">{counts.data ? count : '–'}</span>
                <span className="count-card__label">{t(`routeStatus.${status}`)}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <form className="filter-bar" aria-label={t('office.filters.label')} onSubmit={(e) => e.preventDefault()}>
        <label className="field field--inline">
          <span>{t('office.filters.status')}</span>
          <select value={filters.status} onChange={(e) => set('status', e.target.value as OfficeFilters['status'])}>
            <option value="">{t('office.filters.allStatuses')}</option>
            {ROUTE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`routeStatus.${s}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--inline">
          <span>{t('office.filters.category')}</span>
          <select value={filters.category} onChange={(e) => set('category', e.target.value as OfficeFilters['category'])}>
            <option value="">{t('office.filters.allCategories')}</option>
            {REPORT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--inline">
          <span>{t('office.filters.from')}</span>
          <input type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => set('from', e.target.value)} />
        </label>
        <label className="field field--inline">
          <span>{t('office.filters.to')}</span>
          <input type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => set('to', e.target.value)} />
        </label>
        <button type="button" className="button button--small" onClick={() => change(DEFAULT_OFFICE_FILTERS)}>
          {t('common.reset')}
        </button>
      </form>

      {reports.error && (
        <div className="alert alert--error" role="alert">
          <p>{reports.error}</p>
          <button type="button" className="button button--small" onClick={reports.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {reports.loading && !reports.data && <p role="status">{t('office.list.loading')}</p>}

      {reports.data && (
        <section className="stack" aria-label={t('office.list.label')}>
          <p className="muted small">{t('office.list.count', { count: list.length })}</p>
          {list.length === 0 ? (
            <p className="card">{t('office.list.empty')}</p>
          ) : (
            <ul className="list office-list">
              {list.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/office/reports/${r.id}`}
                    className={`card office-report${r.is_critical ? ' office-report--critical' : ''}`}
                  >
                    <div className="office-report__head">
                      <strong>
                        <CategoryList categories={r.categories} />
                      </strong>
                      <span className="badge-row">
                        {r.is_critical && (
                          <span className="badge badge--sev-critical with-icon">
                            <TriangleAlert size={14} aria-hidden="true" />
                            {t('priority.critical')}
                          </span>
                        )}
                        <RouteStatusBadge status={r.route_status} />
                      </span>
                    </div>
                    <p className="small clamp-2">{r.description}</p>
                    <p className="muted small">
                      {r.barangay_name ?? t('office.list.barangayNotSet')} · {formatRelative(r.created_at)} ·{' '}
                      {t('office.list.overall', { status: t(`status.${r.overall_status}`) })}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  )
}
