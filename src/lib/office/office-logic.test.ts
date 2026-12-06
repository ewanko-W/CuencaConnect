import { describe, expect, it } from 'vitest'
import routesSql from '../../../supabase/migrations/20261201000200_report_routes.sql?raw'
import { ROUTE_STATUSES } from '../reports/types'
import { officeFiltersFromSearch, officeFiltersToSearch } from './filters'
import { canReturn, routeActions } from './routeActions'
import { DEFAULT_OFFICE_FILTERS } from './types'

describe('office route actions mirror the database', () => {
  it('offers the next steps for each status', () => {
    expect(routeActions('new').map((a) => a.label)).toEqual(['Mark as received', 'Mark as in progress', 'Mark as resolved'])
    expect(routeActions('in_progress').map((a) => a.to)).toEqual(['resolved'])
    expect(routeActions('returned')).toEqual([])
  })

  it('requires a remark only to reopen resolved work', () => {
    expect(routeActions('resolved')).toEqual([
      { to: 'in_progress', label: 'Reopen (back to in progress)', needsRemark: true },
    ])
    expect(routeActions('new').every((a) => !a.needsRemark)).toBe(true)
  })

  it('lets an office return only open work', () => {
    expect(ROUTE_STATUSES.filter(canReturn)).toEqual(['new', 'acknowledged', 'in_progress'])
    const body = routesSql.slice(routesSql.indexOf('create function public.return_report'))
    expect(body).toContain("v_route.status not in ('new', 'acknowledged', 'in_progress')")
  })

  it('matches the transitions in set_route_status() exactly', () => {
    const body = routesSql.slice(routesSql.indexOf('create function public.set_route_status'))
    const block = body.slice(body.indexOf('array['), body.indexOf('])'))
    const fromDb = [...block.matchAll(/'(\w+)>(\w+)'/g)].map((m) => `${m[1]}>${m[2]}`).sort()
    const fromUi = ROUTE_STATUSES.flatMap((s) => routeActions(s).map((a) => `${s}>${a.to}`)).sort()
    expect(fromUi).toEqual(fromDb)
  })
})

describe('office filters', () => {
  it('round-trip through the URL and ignore invalid values', () => {
    const filters = { status: 'acknowledged', category: 'fire', from: '2026-11-01', to: '2026-11-30' } as const
    expect(officeFiltersFromSearch(officeFiltersToSearch(filters))).toEqual(filters)
    expect(officeFiltersToSearch(DEFAULT_OFFICE_FILTERS).toString()).toBe('')
    expect(officeFiltersFromSearch(new URLSearchParams('status=done&category=x&from=yesterday'))).toEqual(
      DEFAULT_OFFICE_FILTERS,
    )
  })
})
