import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as officeApi from '../lib/office/api'
import type { OfficeReportDetail, OfficeReportRow } from '../lib/office/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../lib/office/api', () => ({
  fetchOfficeCounts: vi.fn(),
  fetchOfficeReports: vi.fn(),
  fetchOfficeReport: vi.fn(),
  setRouteStatus: vi.fn(async () => {}),
  returnReport: vi.fn(async () => {}),
  addRemark: vi.fn(async () => {}),
  subscribeToRoutes: vi.fn(() => () => {}),
}))

const staff = () => authAs('office_staff')

function row(overrides: Partial<OfficeReportRow> = {}): OfficeReportRow {
  return {
    id: 'r1',
    categories: ['fire'],
    description: 'May sunog sa likod ng palengke.',
    overall_status: 'routed',
    route_status: 'new',
    is_critical: true,
    severity: 'critical',
    barangay_name: 'Dita',
    created_at: new Date().toISOString(),
    routed_at: new Date().toISOString(),
    route_updated_at: new Date().toISOString(),
    confirm_count: 0,
    dispute_count: 0,
    ...overrides,
  }
}

function detail(overrides: Partial<OfficeReportDetail> = {}): OfficeReportDetail {
  return {
    id: 'r1',
    categories: ['fire', 'medical'],
    description: 'May sunog sa likod ng palengke, may sugatan.',
    status: 'routed',
    is_critical: true,
    created_at: '2026-11-29T01:00:00Z',
    lat: 13.9079,
    lng: 121.0521,
    location_source: 'gps',
    confirm_count: 1,
    dispute_count: 0,
    community_status: 'pending',
    barangay: { name: 'Dita' },
    routes: [
      { office_id: 2, status: 'new', removed_at: null, office: { name: 'Bureau of Fire Protection - Cuenca', code: 'BFP' } },
      { office_id: 4, status: 'in_progress', removed_at: null, office: { name: 'Municipal Health Office', code: 'MHO' } },
    ],
    events: [{ status: 'routed', note: 'Sent to BFP, MHO.', created_at: '2026-11-29T01:10:00Z' }],
    history: [],
    myRoute: { office_id: 2, status: 'new', return_reason: null, routed_at: '2026-11-29T01:10:00Z', updated_at: '2026-11-29T01:10:00Z' },
    photoUrls: [],
    video: null,
    ...overrides,
  }
}

beforeEach(() => {
  vi.mocked(officeApi.fetchOfficeCounts).mockResolvedValue({ new: 2, acknowledged: 1, in_progress: 0, resolved: 3, returned: 0 })
})
afterEach(() => vi.clearAllMocks())

describe('Office Inbox', () => {
  it('shows counts by status, highlights critical reports, and filters by status', async () => {
    vi.mocked(officeApi.fetchOfficeReports).mockResolvedValue([
      row(),
      row({ id: 'r2', categories: ['road'], is_critical: false, route_status: 'resolved', description: 'Fallen branch.' }),
    ])
    const user = userEvent.setup()
    const { router } = renderWithAuth('/office', staff())

    const list = await screen.findByRole('region', { name: 'Reports routed to your office' })
    const [critical, routine] = within(list).getAllByRole('link')
    expect(critical).toHaveClass('office-report--critical')
    expect(critical).toHaveTextContent('Critical')
    expect(critical).toHaveAttribute('href', '/office/reports/r1')
    expect(routine).not.toHaveClass('office-report--critical')

    const counts = screen.getByRole('list', { name: 'Reports by your status' })
    await waitFor(() => expect(within(counts).getByRole('button', { name: 'Show only Resolved (3)' })).toBeInTheDocument())
    await user.click(within(counts).getByRole('button', { name: 'Show only Resolved (3)' }))
    await waitFor(() =>
      expect(officeApi.fetchOfficeReports).toHaveBeenLastCalledWith({ status: 'resolved', category: '', from: '', to: '' }),
    )
    expect(router.state.location.search).toBe('?status=resolved')
    expect(within(counts).getByRole('button', { name: 'Show only Resolved (3)' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('filters by category and date range', async () => {
    vi.mocked(officeApi.fetchOfficeReports).mockResolvedValue([])
    const user = userEvent.setup()
    renderWithAuth('/office', staff())
    expect(await screen.findByText('No reports match these filters.')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Category' }), 'fire')
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await waitFor(() =>
      expect(officeApi.fetchOfficeReports).toHaveBeenLastCalledWith({ status: '', category: 'fire', from: '2026-11-01', to: '' }),
    )
  })

  it('keeps Inbox highlighted on a report page', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(detail())
    renderWithAuth('/office/reports/r1', staff())
    const nav = await screen.findByRole('navigation', { name: 'Office navigation' })
    expect(within(nav).getByRole('link', { name: 'Inbox' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('Office report', () => {
  it('shows the report, the other offices, and the next steps for the office', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(detail())
    const user = userEvent.setup()
    renderWithAuth('/office/reports/r1', staff())

    expect(await screen.findByText('Critical report: respond as soon as possible.')).toBeInTheDocument()
    const offices = screen.getByRole('region', { name: 'Offices on This Report' })
    expect(offices).toHaveTextContent('Municipal Health Office')
    expect(offices).toHaveTextContent('In Progress')

    const work = screen.getByRole('region', { name: "Your Office's Work" })
    expect(within(work).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Mark as received',
      'Mark as in progress',
      'Mark as resolved',
      'Save Remark',
      'Return to the Municipality',
    ])
    await user.click(within(work).getByRole('button', { name: 'Mark as received' }))
    await user.click(within(work).getByRole('button', { name: 'Confirm: Mark as received' }))
    expect(officeApi.setRouteStatus).toHaveBeenCalledWith('r1', 'acknowledged', '')
  })

  it('never renders a reporter name, phone, or profile id, even if the data held one', async () => {
    const leaked = {
      ...detail(),
      reporter_id: '50000000-0000-4000-8000-000000000001',
      reporter: { display_name: 'Maria Santos (Demo)', phone: '0917 000 0000' },
    } as OfficeReportDetail
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(leaked)
    vi.mocked(officeApi.fetchOfficeReports).mockResolvedValue([
      { ...row(), reporter_id: '50000000-0000-4000-8000-000000000001', display_name: 'Maria Santos (Demo)' } as OfficeReportRow,
    ])

    const { unmount } = renderWithAuth('/office/reports/r1', staff())
    expect(await screen.findByText('May sunog sa likod ng palengke, may sugatan.')).toBeInTheDocument()
    for (const text of ['Maria Santos', '0917 000 0000', '50000000-0000-4000-8000-000000000001']) {
      expect(document.body).not.toHaveTextContent(text)
    }
    expect(screen.queryByText(/Reporter|Nag-ulat/)).not.toBeInTheDocument()
    unmount()

    renderWithAuth('/office', staff())
    expect(await screen.findByText('May sunog sa likod ng palengke.')).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Maria Santos')
    expect(document.body).not.toHaveTextContent('50000000-0000-4000-8000-000000000001')
  })

  it('requires a reason to return a report', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(detail())
    const user = userEvent.setup()
    renderWithAuth('/office/reports/r1', staff())
    const work = await screen.findByRole('region', { name: "Your Office's Work" })
    await user.click(within(work).getByRole('button', { name: 'Return to the Municipality' }))
    const form = within(work).getByRole('form', { name: 'Return to the Municipality' })
    const confirm = within(form).getByRole('button', { name: 'Return Report' })
    expect(confirm).toBeDisabled()
    await user.type(within(form).getByRole('textbox'), 'Not a fire; handled by the barangay.')
    await user.click(confirm)
    expect(officeApi.returnReport).toHaveBeenCalledWith('r1', 'Not a fire; handled by the barangay.')
  })

  it('saves a remark and needs one to reopen resolved work', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(
      detail({ myRoute: { office_id: 2, status: 'resolved', return_reason: null, routed_at: '', updated_at: '' } }),
    )
    const user = userEvent.setup()
    renderWithAuth('/office/reports/r1', staff())
    const work = await screen.findByRole('region', { name: "Your Office's Work" })

    await user.type(within(work).getByRole('textbox', { name: /Remark \(seen by the municipality/ }), 'Site checked again')
    await user.click(within(work).getByRole('button', { name: 'Save Remark' }))
    expect(officeApi.addRemark).toHaveBeenCalledWith('r1', 'Site checked again')
    expect(await within(work).findByRole('status')).toHaveTextContent('Remark saved.')

    await user.click(within(work).getByRole('button', { name: 'Reopen (back to in progress)' }))
    expect(within(work).getByRole('button', { name: /Confirm: Reopen/ })).toBeDisabled()
    expect(within(work).queryByRole('button', { name: 'Return to the Municipality' })).not.toBeInTheDocument()
  })

  it('is read-only after the office returned the report', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(
      detail({ myRoute: { office_id: 2, status: 'returned', return_reason: 'Wrong area', routed_at: '', updated_at: '' } }),
    )
    renderWithAuth('/office/reports/r1', staff())
    const work = await screen.findByRole('region', { name: "Your Office's Work" })
    expect(work).toHaveTextContent('Your office returned this report: Wrong area')
    expect(within(work).queryAllByRole('button')).toEqual([])
  })

  it('shows the database error when an action is refused', async () => {
    vi.mocked(officeApi.fetchOfficeReport).mockResolvedValue(detail())
    vi.mocked(officeApi.setRouteStatus).mockRejectedValueOnce(new Error('This report is not routed to your office'))
    const user = userEvent.setup()
    renderWithAuth('/office/reports/r1', staff())
    const work = await screen.findByRole('region', { name: "Your Office's Work" })
    await user.click(within(work).getByRole('button', { name: 'Mark as resolved' }))
    await user.click(within(work).getByRole('button', { name: 'Confirm: Mark as resolved' }))
    expect(await within(work).findByRole('alert')).toHaveTextContent('This report is not routed to your office.')
  })
})
