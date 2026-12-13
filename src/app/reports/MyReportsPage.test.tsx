import { act, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as reportsApi from '../../lib/reports/api'
import * as notifications from '../../lib/reports/notifications'
import type { NotificationChange, ReportNotification } from '../../lib/reports/notifications'
import type { MyReport } from '../../lib/reports/types'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return { ...actual, fetchMyReports: vi.fn(), fetchReportDetail: vi.fn() }
})

// Realtime stand-in: the test fires the change the channel would deliver.
let fire: ((change: NotificationChange) => void) | null = null
vi.mock('../../lib/reports/notifications', () => ({
  fetchUnreadNotifications: vi.fn(async () => []),
  markReportRead: vi.fn(async () => {}),
  subscribeToMyNotifications: vi.fn((_userId: string, onChange: (change: NotificationChange) => void) => {
    fire = onChange
    return () => {
      fire = null
    }
  }),
}))

afterEach(() => {
  vi.clearAllMocks()
  fire = null
})

const resident = () =>
  authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })

function report(overrides: Partial<MyReport> = {}): MyReport {
  return {
    id: 'r1',
    report_type: 'emergency',
    categories: ['fire'],
    description: 'Smoke behind the market.',
    status: 'routed',
    created_at: '2026-12-05T01:00:00Z',
    updated_at: '2026-12-05T01:00:00Z',
    confirm_count: 0,
    dispute_count: 0,
    ...overrides,
  }
}

const notification = (overrides: Partial<ReportNotification> = {}): ReportNotification => ({
  id: 'n1',
  report_id: 'r1',
  event: 'in_progress',
  office_ids: [],
  created_at: '2026-12-05T02:00:00Z',
  read_at: null,
  ...overrides,
})

describe('My Reports live updates', () => {
  it('reloads when a new update arrives, marks the report, and shows the unread badge', async () => {
    vi.mocked(reportsApi.fetchMyReports).mockResolvedValue([report()])
    renderWithAuth('/app/reports', resident())
    const list = await screen.findByRole('list', { name: 'Submitted reports' })
    expect(within(list).getByText(/^Sent to office$/i)).toBeInTheDocument()
    expect(within(list).queryByText('New Update')).not.toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Resident navigation' })
    expect(within(nav).queryByLabelText(/new update/)).not.toBeInTheDocument()
    expect(notifications.subscribeToMyNotifications).toHaveBeenCalledWith('user-resident', expect.any(Function))

    // An office starts work: the database adds a notification row.
    vi.mocked(reportsApi.fetchMyReports).mockResolvedValue([report({ status: 'in_progress' })])
    vi.mocked(notifications.fetchUnreadNotifications).mockResolvedValue([notification()])
    await act(async () => fire?.({ type: 'INSERT', reportId: 'r1' }))

    expect(await within(list).findByText(/^In progress$/i)).toBeInTheDocument()
    expect(await within(list).findByText('New Update')).toBeInTheDocument()
    expect(within(nav).getByLabelText('1 new update')).toHaveTextContent('1')
    expect(reportsApi.fetchMyReports).toHaveBeenCalledTimes(2)
  })

  it('does not reload the list when a notification is only marked as read', async () => {
    vi.mocked(reportsApi.fetchMyReports).mockResolvedValue([report()])
    vi.mocked(notifications.fetchUnreadNotifications).mockResolvedValue([
      notification(),
      notification({ id: 'n2', event: 'routed' }),
    ])
    renderWithAuth('/app/reports', resident())
    const nav = screen.getByRole('navigation', { name: 'Resident navigation' })
    expect(await within(nav).findByLabelText('2 new updates')).toHaveTextContent('2')

    vi.mocked(notifications.fetchUnreadNotifications).mockResolvedValue([])
    await act(async () => fire?.({ type: 'UPDATE', reportId: 'r1' }))
    await vi.waitFor(() => expect(within(nav).queryByLabelText(/new update/)).not.toBeInTheDocument())
    expect(reportsApi.fetchMyReports).toHaveBeenCalledTimes(1)
  })
})

describe('My Reports: report types', () => {
  it('shows the type of each report', async () => {
    vi.mocked(reportsApi.fetchMyReports).mockResolvedValue([
      report(),
      report({ id: 'r2', report_type: 'community_issue', categories: ['waste'], description: 'Uncollected garbage.' }),
    ])
    renderWithAuth('/app/reports', resident())
    const list = await screen.findByRole('list', { name: /reports/i })
    const items = within(list).getAllByRole('listitem')
    expect(within(items[0]).getByText('Emergency')).toHaveClass('badge--type-emergency')
    expect(within(items[1]).getByText('Community Issue')).toHaveClass('badge--type-community_issue')
  })

  it('offers both report forms when there are no reports yet', async () => {
    vi.mocked(reportsApi.fetchMyReports).mockResolvedValue([])
    renderWithAuth('/app/reports', resident())
    expect(await screen.findByRole('link', { name: 'Report an Emergency' })).toHaveAttribute('href', '/app/report/emergency')
    expect(screen.getByRole('link', { name: 'Report a Community Issue' })).toHaveAttribute('href', '/app/report/issue')
  })
})

describe('Report page', () => {
  it('marks the report\'s updates as read when it is opened', async () => {
    vi.mocked(notifications.fetchUnreadNotifications).mockResolvedValue([notification()])
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue({
      ...report({ status: 'in_progress' }),
      lat: 13.91,
      lng: 121.05,
      location_source: 'gps',
      events: [],
      photoUrls: [],
      videoUrl: null,
      offices: [],
      review_reason: null,
      is_critical: false,
    })
    renderWithAuth('/app/reports/r1', resident())
    await vi.waitFor(() => expect(notifications.markReportRead).toHaveBeenCalledWith('r1'))
    const nav = screen.getByRole('navigation', { name: 'Resident navigation' })
    await vi.waitFor(() => expect(within(nav).queryByLabelText(/new update/)).not.toBeInTheDocument())

    // A newer update while the page is open reloads it.
    vi.mocked(reportsApi.fetchReportDetail).mockClear()
    await act(async () => fire?.({ type: 'INSERT', reportId: 'r1' }))
    await vi.waitFor(() => expect(reportsApi.fetchReportDetail).toHaveBeenCalledWith('r1'))
  })
})
