import { Construction, LayoutList, Siren, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { useEffect, useMemo, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FilterBar } from '../../components/admin/FilterBar'
import { MapLegend } from '../../components/admin/MapLegend'
import { ReportsMap } from '../../components/admin/ReportsMap'
import { SeverityBadge } from '../../components/admin/SeverityBadge'
import { CommunityBadge } from '../../components/reports/CommunityBadge'
import { ReportTypeBadge } from '../../components/reports/ReportTypeBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { fetchActiveOffices, fetchAdminReports, fetchOpenCriticalReports, subscribeToReports } from '../../lib/admin/api'
import { filtersFromSearch, filtersToSearch } from '../../lib/admin/filters'
import { workingRoutes, type AdminOffice, type AdminReport, type ReportFilters } from '../../lib/admin/types'
import { fetchBarangays } from '../../lib/auth/api'
import { typeOfCategory } from '../../lib/reports/reportTypes'
import type { ReportType } from '../../lib/reports/types'
import { formatRelative } from '../../lib/format'
import { useShownTiming } from '../../lib/timing/hooks'
import { useAsyncData } from '../../lib/useAsyncData'

function officeLabel(r: AdminReport, t: TFunction): string {
  const working = workingRoutes(r)
  if (working.length > 0) return working.map((route) => route.office.code).join(', ')
  if (r.suggested_offices.length > 0) {
    return t('admin.command.suggested', { office: r.suggested_offices.map((o) => o.code).join(', ') })
  }
  return '—'
}

/** Critical reports that are still open, regardless of the filters. */
export function CriticalPanel({ reports }: { reports: AdminReport[] }) {
  const { t } = useTranslation()
  if (reports.length === 0) return null
  return (
    <section className="critical-panel" aria-labelledby="critical-title">
      <h2 id="critical-title" className="with-icon">
        <TriangleAlert size={20} aria-hidden="true" />
        <span>{t('admin.command.criticalTitle', { count: reports.length })}</span>
      </h2>
      <p className="small">{t('admin.command.criticalNote')}</p>
      <ul className="critical-panel__list">
        {reports.map((r) => (
          <li key={r.id}>
            <Link to={`/admin/command/${r.id}`} className="critical-panel__item">
              <strong>
                <CategoryList categories={r.categories} />
              </strong>
              <ReportTypeBadge type={r.report_type} />
              <span>{r.barangay?.name ?? t('admin.command.barangayNotSet')}</span>
              <span>
                {workingRoutes(r).length > 0
                  ? t('admin.command.routedTo', { office: workingRoutes(r).map((route) => route.office.code).join(', ') })
                  : t('admin.command.notRouted')}
              </span>
              <CommunityBadge status={r.community_status} />
              <span>{formatRelative(r.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

const TABS: { type: ReportType | ''; labelKey: 'admin.command.tabAll' | 'admin.command.tabEmergency' | 'admin.command.tabCommunity'; Icon: typeof Siren }[] = [
  { type: '', labelKey: 'admin.command.tabAll', Icon: LayoutList },
  { type: 'emergency', labelKey: 'admin.command.tabEmergency', Icon: Siren },
  { type: 'community_issue', labelKey: 'admin.command.tabCommunity', Icon: Construction },
]

/** All / Emergencies / Community Issues. The other filters are kept (a category of the other type is dropped). */
function TypeTabs({ filters, offices }: { filters: ReportFilters; offices: AdminOffice[] }) {
  const { t } = useTranslation()
  return (
    <nav className="type-tabs" aria-label={t('admin.command.typeTabs')}>
      {TABS.map(({ type, labelKey, Icon }) => {
        const active = filters.reportType === type
        const category = filters.category && type && typeOfCategory(filters.category) !== type ? '' : filters.category
        const office = offices.find((o) => o.id === filters.officeId)
        const officeId = office && type && office.handles_type !== type ? '' : filters.officeId
        const search = filtersToSearch({ ...filters, reportType: type, category, officeId }).toString()
        return (
          <Link
            key={type || 'all'}
            to={{ pathname: '/admin/command', search: search ? `?${search}` : '' }}
            className={active ? 'active' : undefined}
            aria-current={active ? 'page' : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            {t(labelKey)}
          </Link>
        )
      })}
    </nav>
  )
}

export function CommandPage() {
  const { t } = useTranslation()
  const [search, setSearch] = useSearchParams()
  const navigate = useNavigate()
  const filters = useMemo(() => filtersFromSearch(search), [search])
  const filterKey = search.toString()

  const reports = useAsyncData(() => fetchAdminReports(filters), [filterKey])
  const critical = useAsyncData(fetchOpenCriticalReports, [])
  const barangays = useAsyncData(fetchBarangays, [])
  const offices = useAsyncData(fetchActiveOffices, [])

  const { reload: reloadReports } = reports
  const { reload: reloadCritical } = critical
  // Timing log (testing only): the first time a report row appears after a Realtime update.
  const liveReload = useRef(false)
  useEffect(
    () =>
      subscribeToReports(() => {
        liveReload.current = true
        reloadReports()
        reloadCritical()
      }),
    [reloadReports, reloadCritical],
  )
  const shownIds = useMemo(() => reports.data?.map((r) => r.id) ?? null, [reports.data])
  useShownTiming(shownIds, liveReload, 'report_shown_on_dashboard', 'report')

  function changeFilters(next: ReportFilters) {
    setSearch(filtersToSearch(next), { replace: true })
  }

  const list = reports.data ?? []
  const open = (id: string) => navigate(`/admin/command/${id}`)

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.command.title')}</h1>
        <p className="muted">{t('admin.command.intro')}</p>
      </header>

      <CriticalPanel reports={critical.data ?? []} />

      <TypeTabs filters={filters} offices={offices.data ?? []} />

      <FilterBar
        filters={filters}
        barangays={barangays.data ?? []}
        offices={offices.data ?? []}
        onChange={changeFilters}
      />

      {reports.error && (
        <div className="alert alert--error" role="alert">
          {reports.error}{' '}
          <button type="button" className="button button--small" onClick={reports.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}

      <div className="command-grid">
        <div>
          <ReportsMap reports={list} onSelect={open} />
          <MapLegend />
        </div>

        <div className="table-wrap">
          <table className="data-table" aria-label={t('admin.command.tableLabel')}>
            <caption className="muted small">
              {reports.loading && !reports.data ? t('common.loading') : t('admin.command.count', { count: list.length })}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('admin.command.colPriority')}</th>
                <th scope="col">{t('admin.command.colReport')}</th>
                <th scope="col">{t('admin.command.colStatus')}</th>
                <th scope="col">{t('admin.command.colOffice')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={r.is_critical ? 'row--critical' : undefined}>
                  <td>
                    <SeverityBadge severity={r.severity} />
                  </td>
                  <td>
                    <Link to={`/admin/command/${r.id}`} className="table-link">
                      <CategoryList categories={r.categories} />
                    </Link>
                    <ReportTypeBadge type={r.report_type} />
                    <div className="small clamp-2">{r.description}</div>
                    <div className="muted small">
                      {r.barangay?.name ?? t('admin.command.barangayNotSet')} · {formatRelative(r.created_at)}
                    </div>
                  </td>
                  <td>
                    <div className="badge-stack">
                      <StatusBadge status={r.status} />
                      <CommunityBadge status={r.community_status} />
                    </div>
                  </td>
                  <td className="small">{officeLabel(r, t)}</td>
                </tr>
              ))}
              {!reports.loading && list.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    {t('admin.command.noMatches')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
