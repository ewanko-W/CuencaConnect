import { describe, expect, it } from 'vitest'
import routesSql from '../../../supabase/migrations/20261201000200_report_routes.sql?raw'
import { alertRow } from './api'
import { summarize } from './auditSummary'
import { ACTIVE_STATUSES, filterConditions, filtersFromSearch, filtersToSearch } from './filters'
import { canRoute, reviewActions } from './reviewActions'
import { DEFAULT_FILTERS, type AlertInput, type AuditEntry, type ReviewStatus } from './types'
import { validateAlert } from './validateAlert'

describe('report filters', () => {
  it('defaults to open reports only', () => {
    expect(filterConditions(DEFAULT_FILTERS)).toEqual([{ op: 'in', column: 'status', value: ACTIVE_STATUSES }])
  })

  it('maps the report type tab to report_type', () => {
    expect(filterConditions({ ...DEFAULT_FILTERS, reportType: 'community_issue', status: 'all' })).toEqual([
      { op: 'eq', column: 'report_type', value: 'community_issue' },
    ])
  })

  it('maps category and office (any of the report\'s), status, priority, and barangay to columns', () => {
    expect(
      filterConditions({ reportType: 'emergency', category: 'fire', status: 'resolved', severity: 'critical', barangayId: 6, officeId: 2 }),
    ).toEqual([
      { op: 'eq', column: 'report_type', value: 'emergency' },
      { op: 'contains', column: 'categories', value: ['fire'] },
      { op: 'eq', column: 'status', value: 'resolved' },
      { op: 'eq', column: 'severity', value: 'critical' },
      { op: 'eq', column: 'barangay_id', value: 6 },
      { op: 'contains', column: 'office_ids', value: [2] },
    ])
  })

  it('applies no status condition for "all"', () => {
    expect(filterConditions({ ...DEFAULT_FILTERS, status: 'all' })).toEqual([])
  })

  it('round-trips through the URL so filtered views can be bookmarked', () => {
    const filters = { reportType: 'emergency', category: 'flood', status: 'all', severity: 'high', barangayId: 14, officeId: 5 } as const
    expect(filtersToSearch(filters).get('type')).toBe('emergency')
    expect(filtersFromSearch(filtersToSearch(filters))).toEqual(filters)
    expect(filtersToSearch(DEFAULT_FILTERS).toString()).toBe('')
    expect(filtersFromSearch(new URLSearchParams('barangay=abc')).barangayId).toBe('')
  })

  it('ignores an unknown type and a category of the other type', () => {
    expect(filtersFromSearch(new URLSearchParams('type=other')).reportType).toBe('')
    expect(filtersFromSearch(new URLSearchParams('type=community_issue&category=fire'))).toMatchObject({
      reportType: 'community_issue',
      category: '',
    })
    expect(filtersFromSearch(new URLSearchParams('category=other')).category).toBe('')
    expect(filtersFromSearch(new URLSearchParams('category=road')).category).toBe('road')
  })
})

describe('review actions mirror the database', () => {
  it('offers accept, reject, and duplicate for a pending report', () => {
    expect(reviewActions('pending').map((a) => a.label)).toEqual(['Accept', 'Reject', 'Mark as duplicate'])
  })

  it('offers only reopening for rejected and duplicate reports', () => {
    expect(reviewActions('rejected')).toEqual([{ to: 'pending', label: 'Reopen', needsReason: true, tone: 'default' }])
    expect(reviewActions('duplicate').map((a) => a.to)).toEqual(['pending'])
  })

  it('requires a reason for everything except accepting', () => {
    expect(reviewActions('pending').map((a) => [a.to, a.needsReason])).toEqual([
      ['accepted', false],
      ['rejected', true],
      ['duplicate', true],
    ])
  })

  it('routes only pending and accepted reports', () => {
    expect(canRoute('pending')).toBe(true)
    expect(canRoute('accepted')).toBe(true)
    expect(canRoute('rejected')).toBe(false)
    expect(canRoute('duplicate')).toBe(false)
  })

  it('matches the transitions in review_report() exactly', () => {
    const body = routesSql.slice(routesSql.indexOf('create function public.review_report'))
    const block = body.slice(body.indexOf('array['), body.indexOf('])'))
    const fromDb = [...block.matchAll(/'(\w+)>(\w+)'/g)].map((m) => `${m[1]}>${m[2]}`).sort()
    const reviews: ReviewStatus[] = ['pending', 'accepted', 'rejected', 'duplicate']
    const fromUi = reviews.flatMap((r) => reviewActions(r).map((a) => `${r}>${a.to}`)).sort()
    expect(fromUi).toEqual(fromDb)
  })

  it('treats the same statuses as open as is_active_report_status()', () => {
    const body = routesSql.slice(routesSql.indexOf('create or replace function public.is_active_report_status'))
    const list = /select s in \(([^)]*)\)/.exec(body)?.[1] ?? ''
    expect([...list.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(ACTIVE_STATUSES)
  })
})

describe('alerts', () => {
  const input: AlertInput = {
    titleEn: ' Flood warning ',
    bodyEn: ' Move to higher ground. ',
    titleFil: ' Babala sa baha ',
    bodyFil: ' Lumikas sa mataas na lugar. ',
    level: 'warning',
    scope: 'barangay',
    targetBarangayIds: [6, 9],
    expiresInHours: 24,
  }

  it('builds the row to insert, trimming text and computing expiry', () => {
    const now = new Date('2026-11-27T00:00:00Z')
    expect(alertRow(input, now)).toEqual({
      title_en: 'Flood warning',
      body_en: 'Move to higher ground.',
      title_fil: 'Babala sa baha',
      body_fil: 'Lumikas sa mataas na lugar.',
      level: 'warning',
      scope: 'barangay',
      target_barangay_ids: [6, 9],
      starts_at: '2026-11-27T00:00:00.000Z',
      expires_at: '2026-11-28T00:00:00.000Z',
    })
  })

  it('sends no barangay targets for municipality-wide alerts', () => {
    expect(alertRow({ ...input, scope: 'municipality', expiresInHours: null }).target_barangay_ids).toEqual([])
  })

  it('stores empty Filipino text as null (English only)', () => {
    expect(alertRow({ ...input, titleFil: ' ', bodyFil: '' })).toMatchObject({ title_fil: null, body_fil: null })
  })

  it('validates title, message, and barangay selection', () => {
    expect(validateAlert(input)).toBeNull()
    expect(validateAlert({ ...input, titleEn: 'x' })).toMatch(/title/)
    expect(validateAlert({ ...input, bodyFil: '' })).toMatch(/both the Filipino title and message/)
    expect(validateAlert({ ...input, titleFil: '', bodyFil: '' })).toBeNull()
    expect(validateAlert({ ...input, targetBarangayIds: [] })).toMatch(/barangay/)
  })
})

describe('audit summaries', () => {
  const base: AuditEntry = {
    id: 1,
    created_at: '2026-11-27T00:00:00Z',
    action: '',
    table_name: null,
    record_id: null,
    old_data: null,
    new_data: null,
    actor_name: 'Demo Admin',
    actor_role: 'admin',
  }

  it('describes routing, reviews, and office actions', () => {
    expect(summarize({ ...base, action: 'app_settings.update', old_data: { timing_log_enabled: false }, new_data: { timing_log_enabled: true } })).toBe(
      'Turned the test timing log on',
    )
    expect(summarize({ ...base, action: 'timing_events.clear', new_data: { rows_deleted: 42 } })).toBe(
      'Cleared the test timing log (42 events)',
    )
    expect(summarize({ ...base, action: 'report.routed', new_data: { assigned_office_id: 2, note: 'Nearest' } })).toBe(
      'Routed to office #2 (Nearest)',
    )
    expect(summarize({ ...base, action: 'report.routed', new_data: { added_office_ids: [2, 4], note: null } })).toBe(
      'Sent to offices #2, #4',
    )
    expect(
      summarize({
        ...base,
        action: 'report.reviewed',
        old_data: { review_status: 'pending' },
        new_data: { review_status: 'rejected', reason: 'Not an incident' },
      }),
    ).toBe('Review: pending to rejected (Not an incident)')
    expect(summarize({ ...base, action: 'report.returned', new_data: { office_id: 3, reason: 'Wrong area' } })).toBe(
      'Office #3 returned the report (Wrong area)',
    )
    expect(
      summarize({ ...base, action: 'report.status_changed', old_data: { status: 'routed' }, new_data: { status: 'resolved' } }),
    ).toBe('routed to resolved')
  })

  it('lists changed fields for generic updates', () => {
    expect(
      summarize({
        ...base,
        action: 'keywords.update',
        old_data: { severity: 'high', is_active: true, updated_at: 'a' },
        new_data: { severity: 'critical', is_active: true, updated_at: 'b' },
      }),
    ).toBe('Changed severity')
  })
})
