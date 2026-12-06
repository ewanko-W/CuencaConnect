import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pinIcon } from '../components/map/pinIcon'
import * as adminApi from '../lib/admin/api'
import type { AdminReport, AdminReportDetail, AdminRoute } from '../lib/admin/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../components/admin/ReportsMap', () => ({
  ReportsMap: ({ reports }: { reports: AdminReport[] }) => <div role="region" aria-label="Map of reports">{reports.length} pins</div>,
}))
vi.mock('../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, fetchBarangays: vi.fn(async () => [{ id: 6, name: 'Dita' }]) }
})
vi.mock('../lib/admin/api', () => ({
  fetchAdminReports: vi.fn(async () => []),
  fetchOpenCriticalReports: vi.fn(async () => []),
  subscribeToReports: vi.fn(() => () => {}),
  fetchAdminReport: vi.fn(),
  fetchActiveOffices: vi.fn(),
  routeReport: vi.fn(async () => {}),
  removeRoute: vi.fn(async () => {}),
  reviewReport: vi.fn(async () => {}),
  reclassifyReport: vi.fn(async () => {}),
  fetchPossibleDuplicates: vi.fn(async () => []),
}))
vi.mock('../lib/admin/critical', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/admin/critical')>()
  return { ...actual, fetchUnseenCritical: vi.fn(async () => []), subscribeToCriticalChanges: vi.fn(() => () => {}) }
})

const BFP = { id: 2, name: 'Bureau of Fire Protection - Cuenca', code: 'BFP' }
const MEO = { id: 5, name: 'Municipal Engineering Office', code: 'MEO' }

function report(overrides: Partial<AdminReport> = {}): AdminReport {
  return {
    id: 'r1',
    report_type: 'community_issue',
    categories: ['utilities'],
    description: 'Live wire on the road; a dog was electrocuted.',
    status: 'submitted',
    severity: 'critical',
    is_critical: true,
    priority_score: 400,
    created_at: new Date().toISOString(),
    lat: 13.9079,
    lng: 121.0521,
    confirm_count: 0,
    dispute_count: 0,
    community_status: 'pending',
    matched_keywords: ['electrocuted'],
    barangay: { id: 6, name: 'Dita' },
    suggested_office_ids: [MEO.id],
    suggested_offices: [MEO],
    review_status: 'pending',
    office_ids: [],
    routes: [],
    ...overrides,
  }
}

function detail(overrides: Partial<AdminReportDetail> = {}): AdminReportDetail {
  return {
    ...report(),
    location_source: 'gps',
    gps_accuracy_m: 9,
    resolved_at: null,
    reporter: { display_name: 'Maria Santos (Demo)' },
    events: [{ status: 'submitted', note: null, created_at: '2026-12-06T01:00:00Z' }],
    review_reason: null,
    reviewed_at: null,
    history: [],
    adminRoutes: [],
    photoUrls: [],
    video: null,
    ...overrides,
  }
}

const route = (office: typeof BFP, overrides: Partial<AdminRoute> = {}): AdminRoute => ({
  office_id: office.id,
  office_name: office.name,
  office_code: office.code,
  status: 'new',
  return_reason: null,
  routed_at: '2026-12-06T01:00:00Z',
  updated_at: '2026-12-06T01:00:00Z',
  removed_at: null,
  removal_reason: null,
  ...overrides,
})

const admin = () => authAs('admin')

beforeEach(() => {
  vi.mocked(adminApi.fetchActiveOffices).mockResolvedValue([
    { ...BFP, handles_type: 'emergency', handles_categories: ['fire'] },
    { ...MEO, handles_type: 'community_issue', handles_categories: ['road', 'utilities'] },
  ])
})
afterEach(() => vi.clearAllMocks())

describe('Command Center: report type tabs', () => {
  it('shows All, Emergencies, and Community Issues, with All current by default', async () => {
    renderWithAuth('/admin/command', admin())
    const tabs = await screen.findByRole('navigation', { name: 'Report types' })
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['All Reports', 'Emergencies', 'Community Issues'])
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent('All Reports')
    await waitFor(() => expect(adminApi.fetchAdminReports).toHaveBeenLastCalledWith(expect.objectContaining({ reportType: '' })))
  })

  it('filters by type, keeps it in the URL, and lists only that type\'s categories and offices', async () => {
    const user = userEvent.setup()
    const { router } = renderWithAuth('/admin/command?category=road', admin())
    const tabs = await screen.findByRole('navigation', { name: 'Report types' })
    await user.click(within(tabs).getByRole('link', { name: 'Emergencies' }))

    // The Road category belongs to the other type, so it is dropped.
    await waitFor(() => expect(router.state.location.search).toBe('?type=emergency'))
    expect(within(tabs).getByRole('link', { current: 'page' })).toHaveTextContent('Emergencies')
    await waitFor(() =>
      expect(adminApi.fetchAdminReports).toHaveBeenLastCalledWith(expect.objectContaining({ reportType: 'emergency', category: '' })),
    )
    const category = screen.getByRole('combobox', { name: 'Category' })
    expect(within(category).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'All categories',
      'Fire',
      'Flood or Landslide',
      'Medical Emergency',
      'Road Accident',
      'Crime or Peace and Order',
      'Other Emergency',
    ])
    const office = screen.getByRole('combobox', { name: 'Office' })
    await waitFor(() => expect(within(office).getAllByRole('option').map((o) => o.textContent)).toEqual(['All offices', 'BFP']))
  })

  it('always lists critical reports of both types in the Critical panel, whatever the tab', async () => {
    vi.mocked(adminApi.fetchOpenCriticalReports).mockResolvedValue([
      report(),
      report({ id: 'r2', report_type: 'emergency', categories: ['fire'], description: 'Sunog' }),
    ])
    renderWithAuth('/admin/command?type=emergency', admin())
    const panel = await screen.findByRole('region', { name: /critical, open \(2\)/i })
    expect(within(panel).getByText('Community Issue')).toBeInTheDocument()
    expect(within(panel).getByText('Emergency')).toBeInTheDocument()
  })

  it('shows a legend for the pin shapes', async () => {
    renderWithAuth('/admin/command', admin())
    const legend = await screen.findByRole('list', { name: 'Map legend' })
    expect(legend).toHaveTextContent('Emergency (round pin)')
    expect(legend).toHaveTextContent('Community issue (square pin)')
    expect(legend).toHaveTextContent('Critical (red, pulsing)')
  })
})

describe('Map pins by report type', () => {
  it('uses a square pin for community issues and a round pin for emergencies', () => {
    expect(pinIcon('utilities', 'low', 'community_issue').options.className).toBe('map-pin map-pin--low map-pin--issue')
    expect(pinIcon('fire', 'low', 'emergency').options.className).toBe('map-pin map-pin--low')
    expect(pinIcon('fire', 'low')).toBe(pinIcon('fire', 'low', 'emergency'))
  })
})

describe('Admin report page: routing and reclassification', () => {
  it('lists only offices of the report\'s type in the office picker', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail({ is_critical: false, severity: 'low' }))
    renderWithAuth('/admin/command/r1', admin())
    const routing = await screen.findByRole('form', { name: 'Send to offices' })
    await within(routing).findByRole('checkbox', { name: /Municipal Engineering Office/ })
    expect(within(routing).queryByRole('checkbox', { name: /Bureau of Fire Protection/ })).not.toBeInTheDocument()
    expect(within(routing).getByText('Only offices that handle Community Issue reports are listed.')).toBeInTheDocument()
  })

  it('offers Reclassify as Emergency first for a critical community issue and sends the new categories and reason', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail())
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())

    const card = await screen.findByRole('region', { name: 'Reclassify Report' })
    // It comes before the Review card.
    const review = screen.getByRole('region', { name: 'Review' })
    expect(card.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card).toHaveTextContent('Triage marked this community issue critical.')
    await user.click(within(card).getByRole('button', { name: 'Reclassify as Emergency' }))

    const form = within(card).getByRole('form', { name: 'Reclassify as Emergency' })
    expect(within(form).queryByRole('checkbox', { name: /Streetlights/ })).not.toBeInTheDocument()
    const move = within(form).getByRole('button', { name: 'Move to Emergency' })
    expect(move).toBeDisabled()
    await user.click(within(form).getByRole('checkbox', { name: /Other Emergency/ }))
    expect(move).toBeDisabled() // a reason is still required
    await user.type(within(form).getByRole('textbox'), 'Live wire: danger to life.')
    await user.click(move)

    expect(adminApi.reclassifyReport).toHaveBeenCalledWith('r1', 'emergency', ['other_emergency'], 'Live wire: danger to life.')
    expect(await within(card).findByRole('status')).toHaveTextContent('The report was moved to Emergency.')
  })

  it('cannot reclassify while an office is working on the report', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        report_type: 'emergency',
        categories: ['fire'],
        is_critical: false,
        status: 'in_progress',
        review_status: 'accepted',
        office_ids: [BFP.id],
        adminRoutes: [route(BFP, { status: 'acknowledged' })],
      }),
    )
    renderWithAuth('/admin/command/r1', admin())
    const card = await screen.findByRole('region', { name: 'Reclassify Report' })
    expect(card).toHaveTextContent('Remove the offices working on this report, or wait until they return it')
    expect(within(card).getByRole('button', { name: 'Reclassify as Community Issue' })).toBeDisabled()
  })

  it('allows it once every office returned the report, and shows a refusal from the database', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        report_type: 'emergency',
        categories: ['fire'],
        is_critical: false,
        status: 'accepted',
        review_status: 'accepted',
        adminRoutes: [route(BFP, { status: 'returned', return_reason: 'Not a fire' })],
      }),
    )
    vi.mocked(adminApi.reclassifyReport).mockRejectedValueOnce(
      new Error('Remove the offices working on this report before reclassifying it.'),
    )
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())
    const card = await screen.findByRole('region', { name: 'Reclassify Report' })
    await user.click(within(card).getByRole('button', { name: 'Reclassify as Community Issue' }))
    await user.click(within(card).getByRole('checkbox', { name: /Garbage and Environment/ }))
    await user.type(within(card).getByRole('textbox'), 'Burning leaves, not a fire emergency.')
    await user.click(within(card).getByRole('button', { name: 'Move to Community Issue' }))
    expect(await within(card).findByRole('alert')).toHaveTextContent(
      'Remove the offices working on this report before reclassifying it.',
    )
  })

  it('shows the reclassification in the routing history with both types', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        report_type: 'emergency',
        categories: ['other_emergency'],
        history: [
          {
            id: 9,
            event: 'reclassified',
            from_status: 'community_issue',
            to_status: 'emergency',
            note: 'Live wire: danger to life.',
            created_at: '2026-12-06T02:00:00Z',
            office: null,
            actor: { display_name: 'Demo Admin' },
          },
        ],
      }),
    )
    renderWithAuth('/admin/command/r1', admin())
    const history = await screen.findByRole('region', { name: 'Routing History' })
    expect(history).toHaveTextContent('Moved from Community Issue to Emergency')
    expect(history).toHaveTextContent('Live wire: danger to life.')
  })
})
