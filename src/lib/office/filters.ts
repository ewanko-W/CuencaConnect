import { REPORT_CATEGORIES, ROUTE_STATUSES } from '../reports/types'
import type { OfficeFilters } from './types'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Filters live in the URL so a filtered inbox can be bookmarked. */
export function officeFiltersToSearch(filters: OfficeFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.category) params.set('category', filters.category)
  if (filters.from) params.set('from', filters.from)
  if (filters.to) params.set('to', filters.to)
  return params
}

export function officeFiltersFromSearch(params: URLSearchParams): OfficeFilters {
  const status = params.get('status') ?? ''
  const category = params.get('category') ?? ''
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  return {
    status: (ROUTE_STATUSES as string[]).includes(status) ? (status as OfficeFilters['status']) : '',
    category: (REPORT_CATEGORIES as readonly string[]).includes(category) ? (category as OfficeFilters['category']) : '',
    from: DATE.test(from) ? from : '',
    to: DATE.test(to) ? to : '',
  }
}
