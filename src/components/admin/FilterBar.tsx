import { useTranslation } from 'react-i18next'
import type { OfficeRef, ReportFilters, StatusFilter } from '../../lib/admin/types'
import { categoriesOfType } from '../../lib/reports/reportTypes'
import { DEFAULT_FILTERS, SEVERITIES } from '../../lib/admin/types'
import type { Barangay } from '../../lib/auth/types'
import { REPORT_CATEGORIES, REPORT_STATUSES, type ReportType } from '../../lib/reports/types'

export function FilterBar({
  filters,
  barangays,
  offices,
  onChange,
}: {
  filters: ReportFilters
  barangays: Barangay[]
  /** With handles_type, only the offices of the selected tab's type are listed. */
  offices: (OfficeRef & { handles_type?: ReportType })[]
  onChange: (next: ReportFilters) => void
}) {
  const { t } = useTranslation()
  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'active', label: t('admin.filters.open') },
    { value: 'all', label: t('admin.filters.allStatuses') },
    ...REPORT_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
  ]
  // On the Emergencies or Community Issues tab, only that type's categories and offices.
  const categories = filters.reportType ? categoriesOfType(filters.reportType) : REPORT_CATEGORIES
  const officeOptions = filters.reportType
    ? offices.filter((o) => !o.handles_type || o.handles_type === filters.reportType)
    : offices
  const set = <K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) => onChange({ ...filters, [key]: value })

  return (
    <form className="filter-bar" aria-label={t('admin.filters.label')} onSubmit={(e) => e.preventDefault()}>
      <label className="field field--inline">
        <span>{t('admin.filters.category')}</span>
        <select value={filters.category} onChange={(e) => set('category', e.target.value as ReportFilters['category'])}>
          <option value="">{t('admin.filters.allCategories')}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {t(`categories.${c}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field field--inline">
        <span>{t('admin.filters.status')}</span>
        <select value={filters.status} onChange={(e) => set('status', e.target.value as StatusFilter)}>
          {statusOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field field--inline">
        <span>{t('admin.filters.priority')}</span>
        <select value={filters.severity} onChange={(e) => set('severity', e.target.value as ReportFilters['severity'])}>
          <option value="">{t('admin.filters.allPriorities')}</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {t(`priority.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field field--inline">
        <span>{t('admin.filters.barangay')}</span>
        <select
          value={filters.barangayId === '' ? '' : String(filters.barangayId)}
          onChange={(e) => set('barangayId', e.target.value ? Number(e.target.value) : '')}
        >
          <option value="">{t('admin.filters.allBarangays')}</option>
          {barangays.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field field--inline">
        <span>{t('admin.filters.office')}</span>
        <select
          value={filters.officeId === '' ? '' : String(filters.officeId)}
          onChange={(e) => set('officeId', e.target.value ? Number(e.target.value) : '')}
        >
          <option value="">{t('admin.filters.allOffices')}</option>
          {officeOptions.map((o) => (
            <option key={o.id} value={o.id}>
              {o.code}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="button button--small" onClick={() => onChange({ ...DEFAULT_FILTERS, reportType: filters.reportType })}>
        {t('common.reset')}
      </button>
    </form>
  )
}
