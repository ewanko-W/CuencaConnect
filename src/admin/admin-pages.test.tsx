import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as adminApi from '../lib/admin/api'
import type { AdminReport, AdminReportDetail, AdminRoute, Keyword } from '../lib/admin/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../components/admin/ReportsMap', () => ({
  ReportsMap: ({ reports }: { reports: AdminReport[] }) => <div role="region" aria-label="Map of reports">{reports.length} pins</div>,
}))
vi.mock('../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return {
    ...actual,
    fetchBarangays: vi.fn(async () => [
      { id: 6, name: 'Dita' },
      { id: 14, name: 'Barangay 1 (Poblacion)' },
    ]),
  }
})
vi.mock('../lib/admin/api', () => ({
  fetchAdminReports: vi.fn(),
  fetchOpenCriticalReports: vi.fn(),
  subscribeToReports: vi.fn(() => () => {}),
  fetchAdminReport: vi.fn(),
  fetchActiveOffices: vi.fn(),
  routeReport: vi.fn(async () => {}),
  removeRoute: vi.fn(async () => {}),
  reviewReport: vi.fn(async () => {}),
  fetchAllAlerts: vi.fn(async () => []),
  broadcastAlert: vi.fn(async () => {}),
  checkAlertText: vi.fn(async () => []),
  setAlertActive: vi.fn(async () => {}),
  fetchKeywords: vi.fn(),
  addKeyword: vi.fn(async () => {}),
  updateKeyword: vi.fn(async () => {}),
  deleteKeyword: vi.fn(async () => {}),
  previewTriage: vi.fn(),
  fetchAuditEntries: vi.fn(async () => []),
  fetchThresholds: vi.fn(async () => ({
    min_confirms: 3,
    min_disputes: 3,
    dominance_ratio: 2,
    similar_radius_m: 150,
    similar_window_hours: 24,
    updated_at: 't1',
  })),
  updateThresholds: vi.fn(async () => {}),
  fetchPossibleDuplicates: vi.fn(async () => []),
}))

const BFP = { id: 2, name: 'Bureau of Fire Protection - Cuenca', code: 'BFP' }
const MEO = { id: 5, name: 'Municipal Engineering Office', code: 'MEO' }
const PNP = { id: 3, name: 'Philippine National Police - Cuenca', code: 'PNP' }

function report(overrides: Partial<AdminReport> = {}): AdminReport {
  return {
    id: 'r1',
    report_type: 'emergency',
    categories: ['fire'],
    description: 'May sunog sa likod ng palengke.',
    status: 'submitted',
    severity: 'critical',
    is_critical: true,
    priority_score: 400,
    created_at: new Date().toISOString(),
    lat: 13.9079,
    lng: 121.0521,
    confirm_count: 0,
    dispute_count: 3,
    community_status: 'disputed',
    matched_keywords: ['sunog'],
    barangay: { id: 6, name: 'Dita' },
    suggested_office_ids: [BFP.id],
    suggested_offices: [BFP],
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
    reporterName: 'Maria Santos (Demo)',
    events: [{ status: 'submitted', note: null, created_at: '2026-11-27T01:00:00Z' }],
    review_reason: null,
    reviewed_at: null,
    history: [],
    adminRoutes: [],
    photoUrls: [],
    video: null,
    ...overrides,
  }
}

const admin = () => authAs('admin')

beforeEach(() => {
  vi.mocked(adminApi.fetchActiveOffices).mockResolvedValue([
    { ...BFP, handles_type: 'emergency', handles_categories: ['fire'] },
    { ...MEO, handles_type: 'community_issue', handles_categories: ['road'] },
    { ...PNP, handles_type: 'emergency', handles_categories: ['crime', 'accident'] },
  ])
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.clearAllMocks())

describe('admin area access', () => {
  it('sends a resident who opens an admin page back to /app', async () => {
    const { router } = renderWithAuth('/admin/keywords', authAs('resident'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/app'))
  })
})

describe('Command Center', () => {
  it('always shows open critical reports, even when the filters hide them', async () => {
    vi.mocked(adminApi.fetchAdminReports).mockResolvedValue([])
    vi.mocked(adminApi.fetchOpenCriticalReports).mockResolvedValue([report()])
    renderWithAuth('/admin/command?category=road', admin())

    const panel = await screen.findByRole('region', { name: /critical, open \(1\)/i })
    expect(within(panel).getByText('NOT ROUTED')).toBeInTheDocument()
    // Disputed by residents, still listed as critical.
    expect(within(panel).getByText('Disputed')).toBeInTheDocument()
    expect(await screen.findByText('No reports match these filters.')).toBeInTheDocument()
  })

  it('lists reports by priority and applies filters from the filter bar', async () => {
    vi.mocked(adminApi.fetchAdminReports).mockResolvedValue([
      // Sent to two offices; the one that returned it is not listed as working on it.
      report({
        status: 'in_progress',
        review_status: 'accepted',
        office_ids: [BFP.id, MEO.id],
        routes: [
          { office_id: BFP.id, status: 'in_progress', removed_at: null, office: BFP },
          { office_id: MEO.id, status: 'returned', removed_at: null, office: MEO },
        ],
      }),
      report({
        id: 'r2',
        report_type: 'community_issue',
        categories: ['road', 'utilities'],
        severity: 'low',
        is_critical: false,
        suggested_office_ids: [MEO.id],
        suggested_offices: [MEO],
        description: 'Pothole',
      }),
    ])
    vi.mocked(adminApi.fetchOpenCriticalReports).mockResolvedValue([])
    const user = userEvent.setup()
    const { router } = renderWithAuth('/admin/command', admin())

    const table = await screen.findByRole('table', { name: 'Reports by priority' })
    await within(table).findByText('Suggested: MEO')
    expect(within(table).getByText('BFP')).toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(screen.getByRole('region', { name: 'Map of reports' })).toHaveTextContent('2 pins')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'critical')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Barangay' }), '6')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Office' }), '5')

    await waitFor(() =>
      expect(adminApi.fetchAdminReports).toHaveBeenLastCalledWith({
        reportType: '',
        category: '',
        status: 'active',
        severity: 'critical',
        barangayId: 6,
        officeId: 5,
      }),
    )
    expect(router.state.location.search).toBe('?priority=critical&barangay=6&office=5')
  })
})

function route(office: { id: number; name: string; code: string }, overrides: Partial<AdminRoute> = {}): AdminRoute {
  return {
    office_id: office.id,
    office_name: office.name,
    office_code: office.code,
    status: 'new',
    return_reason: null,
    routed_at: '2026-11-27T01:00:00Z',
    updated_at: '2026-11-27T01:00:00Z',
    removed_at: null,
    removal_reason: null,
    ...overrides,
  }
}

describe('Admin report detail', () => {
  it('preselects the suggested offices and routes to several at once', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({ suggested_office_ids: [BFP.id, PNP.id], suggested_offices: [BFP, PNP] }),
    )
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())

    const routing = await screen.findByRole('form', { name: 'Send to offices' })
    await waitFor(() => expect(within(routing).getByRole('checkbox', { name: /Bureau of Fire Protection/ })).toBeChecked())
    expect(within(routing).getByRole('checkbox', { name: /Philippine National Police/ })).toBeChecked()
    // Only offices of the report's type (Emergency) are listed.
    expect(within(routing).queryByRole('checkbox', { name: /Municipal Engineering Office/ })).not.toBeInTheDocument()
    expect(within(routing).getByText('Only offices that handle Emergency reports are listed.')).toBeInTheDocument()
    await user.type(within(routing).getByRole('textbox'), 'Nearest stations')
    await user.click(within(routing).getByRole('button', { name: 'Route to Selected Offices' }))

    expect(adminApi.routeReport).toHaveBeenCalledWith('r1', [2, 3], 'Nearest stations')
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Sent to Bureau of Fire Protection - Cuenca, Philippine National Police - Cuenca.',
    )
  })

  it('shows every category, one suggested office per category, and the video', async () => {
    const MHO = { id: 4, name: 'Municipal Health Office', code: 'MHO' }
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        categories: ['fire', 'medical'],
        suggested_office_ids: [BFP.id, MHO.id],
        suggested_offices: [BFP, MHO],
        video: { url: 'https://example.test/video.mp4', durationSeconds: 24.5 },
      }),
    )
    renderWithAuth('/admin/command/r1', admin())

    const heading = await screen.findByRole('heading', { level: 1 })
    expect(heading).toHaveTextContent('Fire')
    expect(heading).toHaveTextContent('Medical')
    const offices = screen.getByRole('region', { name: 'Offices' })
    expect(offices).toHaveTextContent('Triage suggests Bureau of Fire Protection - Cuenca, Municipal Health Office.')
    expect(screen.getByLabelText('Video attached to the report')).toHaveAttribute('src', 'https://example.test/video.mp4')
    expect(screen.getByText('24.5 s')).toBeInTheDocument()
  })

  it('labels the reporter as visible to administrators only', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail())
    renderWithAuth('/admin/command/r1', admin())
    const label = await screen.findByText('Reporter (visible to administrators only)')
    expect(label.tagName).toBe('DT')
    expect(label.nextElementSibling).toHaveTextContent('Maria Santos (Demo)')
  })

  it('lists each office with its status and return reason, and removes an office that has not started', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        status: 'in_progress',
        review_status: 'accepted',
        office_ids: [2, 3],
        adminRoutes: [
          route(BFP, { status: 'returned', return_reason: 'Not a fire' }),
          route(PNP, { status: 'new' }),
        ],
      }),
    )
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())

    const table = await screen.findByRole('list', { name: 'Offices on this report' })
    const [bfp, pnp] = within(table).getAllByRole('listitem')
    expect(bfp).toHaveTextContent('Bureau of Fire Protection - Cuenca')
    expect(bfp).toHaveTextContent('Returned: Not a fire')
    expect(pnp).toHaveTextContent('Sent')
    // Only the office that has not started can be removed, and only with a reason.
    expect(within(table).queryByRole('button', { name: /Remove Bureau/ })).not.toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'Remove Philippine National Police - Cuenca' }))
    const confirm = within(table).getByRole('button', { name: 'Remove Office' })
    expect(confirm).toBeDisabled()
    await user.type(within(table).getByRole('textbox'), 'Added by mistake')
    await user.click(confirm)
    expect(adminApi.removeRoute).toHaveBeenCalledWith('r1', 3, 'Added by mistake')

    // A returned office can be sent the report again; an office still working on it cannot be re-added.
    const routing = screen.getByRole('form', { name: 'Send to offices' })
    expect(within(routing).getByRole('checkbox', { name: /Bureau of Fire Protection/ })).toBeEnabled()
    expect(within(routing).getByRole('checkbox', { name: /Philippine National Police.*already on the report/ })).toBeDisabled()
  })

  it('requires a reason before rejecting', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail())
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())

    const review = await screen.findByRole('region', { name: 'Review' })
    expect(within(review).getByText('Review: Waiting for review')).toBeInTheDocument()
    await user.click(within(review).getByRole('button', { name: 'Reject' }))
    const confirm = within(review).getByRole('button', { name: 'Confirm: Reject' })
    expect(confirm).toBeDisabled()
    await user.type(within(review).getByRole('textbox', { name: /required/i }), 'Duplicate of another fire report')
    await user.click(confirm)
    expect(adminApi.reviewReport).toHaveBeenCalledWith('r1', 'rejected', 'Duplicate of another fire report')
  })

  it('accepts without a reason, and only offers Reopen for a rejected report', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValueOnce(detail())
    const user = userEvent.setup()
    const { unmount } = renderWithAuth('/admin/command/r1', admin())
    const review = await screen.findByRole('region', { name: 'Review' })
    await user.click(within(review).getByRole('button', { name: 'Accept' }))
    await user.click(within(review).getByRole('button', { name: 'Confirm: Accept' }))
    expect(adminApi.reviewReport).toHaveBeenCalledWith('r1', 'accepted', '')
    unmount()

    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({ status: 'rejected', review_status: 'rejected', review_reason: 'Not an incident' }),
    )
    renderWithAuth('/admin/command/r1', admin())
    const rejected = await screen.findByRole('region', { name: 'Review' })
    expect(rejected).toHaveTextContent('Not an incident')
    expect(within(rejected).getAllByRole('button').map((b) => b.textContent)).toEqual(['Reopen'])
    expect(screen.getByText(/cannot be routed\. Reopen the report first/)).toBeInTheDocument()
  })

  it('shows the routing history with who did what', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({
        history: [
          {
            id: 1,
            event: 'routed',
            from_status: null,
            to_status: 'new',
            note: 'Nearest station',
            created_at: '2026-11-27T01:00:00Z',
            office: { name: 'Bureau of Fire Protection - Cuenca' },
            actor: { display_name: 'Demo Admin' },
          },
          {
            id: 2,
            event: 'status_changed',
            from_status: 'new',
            to_status: 'in_progress',
            note: null,
            created_at: '2026-11-27T02:00:00Z',
            office: { name: 'Bureau of Fire Protection - Cuenca' },
            actor: { display_name: 'Demo BFP Staff' },
          },
        ],
      }),
    )
    renderWithAuth('/admin/command/r1', admin())
    const history = await screen.findByRole('region', { name: 'Routing History' })
    expect(history).toHaveTextContent('Sent to Bureau of Fire Protection - Cuenca')
    expect(history).toHaveTextContent('Nearest station')
    expect(history).toHaveTextContent('Bureau of Fire Protection - Cuenca: Sent to In Progress')
    expect(history).toHaveTextContent('by Demo BFP Staff')
  })

  it('shows the database error when an action is refused', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(
      detail({ suggested_office_ids: [BFP.id], suggested_offices: [BFP] }),
    )
    vi.mocked(adminApi.routeReport).mockRejectedValueOnce(new Error('Choose an active office'))
    const user = userEvent.setup()
    renderWithAuth('/admin/command/r1', admin())
    const routing = await screen.findByRole('form', { name: 'Send to offices' })
    await waitFor(() => expect(within(routing).getByRole('checkbox', { name: /Bureau of Fire Protection/ })).toBeChecked())
    await user.click(within(routing).getByRole('button', { name: 'Route to Selected Offices' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose an active office')
  })
})

describe('Alert broadcasting', () => {
  it('requires a barangay for targeted alerts and then broadcasts', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/alerts', admin())
    const form = await screen.findByRole('form', { name: 'New Alert' })

    await user.click(within(form).getByRole('radio', { name: 'Emergency' }))
    await user.type(within(form).getByRole('textbox', { name: 'English title' }), 'Evacuate the creek area')
    await user.type(within(form).getByRole('textbox', { name: 'English message' }), 'Proceed to the barangay hall now.')
    await user.type(within(form).getByRole('textbox', { name: 'Filipino title' }), 'Lumikas mula sa tabi ng sapa')
    await user.click(within(form).getByRole('radio', { name: 'Selected barangays' }))
    await user.click(within(form).getByRole('button', { name: 'Broadcast Alert' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('both the Filipino title and message')
    await user.type(within(form).getByRole('textbox', { name: 'Filipino message' }), 'Pumunta na sa barangay hall.')
    await user.click(within(form).getByRole('button', { name: 'Broadcast Alert' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Select at least one barangay')
    expect(adminApi.broadcastAlert).not.toHaveBeenCalled()

    await user.click(await within(form).findByRole('checkbox', { name: 'Dita' }))
    await user.click(within(form).getByRole('button', { name: 'Broadcast Alert' }))
    expect(adminApi.broadcastAlert).toHaveBeenCalledWith({
      titleEn: 'Evacuate the creek area',
      bodyEn: 'Proceed to the barangay hall now.',
      titleFil: 'Lumikas mula sa tabi ng sapa',
      bodyFil: 'Pumunta na sa barangay hall.',
      level: 'emergency',
      scope: 'barangay',
      targetBarangayIds: [6],
      expiresInHours: 24,
    })
    expect(await within(form).findByRole('status')).toHaveTextContent('Alert broadcast')
  })

  it('warns, without blocking, when the text may contain personal data', async () => {
    vi.mocked(adminApi.checkAlertText).mockResolvedValue(['name', 'phone'])
    const user = userEvent.setup()
    renderWithAuth('/admin/alerts', admin())
    const form = await screen.findByRole('form', { name: 'New Alert' })
    await user.type(within(form).getByRole('textbox', { name: 'English title' }), 'Missing child')
    await user.type(within(form).getByRole('textbox', { name: 'English message' }), 'Call Kap. Santos at 0917 123 4567.')

    const warning = await within(form).findByRole('status', {}, { timeout: 3000 })
    expect(warning).toHaveTextContent('Possible personal data')
    expect(warning).toHaveTextContent("a person's name")
    expect(warning).toHaveTextContent('a phone number')
    expect(adminApi.checkAlertText).toHaveBeenLastCalledWith({
      titleEn: 'Missing child',
      bodyEn: 'Call Kap. Santos at 0917 123 4567.',
      titleFil: '',
      bodyFil: '',
    })
    expect(within(form).getByRole('button', { name: 'Broadcast Alert' })).toBeEnabled()
  })
})

describe('Keyword lists', () => {
  const keywords: Keyword[] = [
    { id: 1, term: 'sunog', lang: 'fil', category: 'fire', severity: 'critical', is_active: true, updated_at: '' },
    { id: 2, term: 'baha', lang: 'fil', category: 'flood', severity: 'medium', is_active: true, updated_at: '' },
    { id: 3, term: 'fire', lang: 'en', category: 'fire', severity: 'critical', is_active: true, updated_at: '' },
  ]

  it('shows the Filipino and English lists and edits them', async () => {
    vi.mocked(adminApi.fetchKeywords).mockResolvedValue(keywords)
    const user = userEvent.setup()
    renderWithAuth('/admin/keywords', admin())

    const filipino = await screen.findByRole('table', { name: 'Filipino keywords' })
    await within(filipino).findByRole('rowheader', { name: 'sunog' })
    expect(within(filipino).queryByRole('rowheader', { name: 'fire' })).not.toBeInTheDocument()

    await user.type(screen.getByRole('textbox', { name: /new filipino keyword/i }), 'Gumuho')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'critical')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(adminApi.addKeyword).toHaveBeenCalledWith({ term: 'gumuho', lang: 'fil', category: null, severity: 'critical' })

    await user.click(screen.getByRole('checkbox', { name: 'baha is active' }))
    expect(adminApi.updateKeyword).toHaveBeenCalledWith(2, { is_active: false })

    await user.click(screen.getByRole('tab', { name: /english/i }))
    expect(await screen.findByRole('table', { name: 'English keywords' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'fire' })).toBeInTheDocument()
  })

  it('previews triage for sample text', async () => {
    vi.mocked(adminApi.fetchKeywords).mockResolvedValue(keywords)
    vi.mocked(adminApi.previewTriage).mockResolvedValue({
      severity: 'critical',
      is_critical: true,
      matched_keywords: ['sunog'],
      suggested_office_names: ['Bureau of Fire Protection - Cuenca', 'Municipal Health Office'],
    })
    const user = userEvent.setup()
    renderWithAuth('/admin/keywords', admin())
    await user.type(await screen.findByRole('textbox', { name: 'Sample report text' }), 'May sunog dito')
    await user.click(screen.getByRole('button', { name: 'Preview Triage' }))
    const result = await screen.findByLabelText('Triage result')
    expect(result).toHaveTextContent('Critical')
    expect(result).toHaveTextContent('Bureau of Fire Protection - Cuenca')
    expect(result).toHaveTextContent('Municipal Health Office')
    expect(adminApi.previewTriage).toHaveBeenCalledWith('May sunog dito', ['other_emergency'])
  })
})

describe('Community verification thresholds', () => {
  it('shows the current thresholds and saves new ones', async () => {
    vi.mocked(adminApi.fetchKeywords).mockResolvedValue([])
    const user = userEvent.setup()
    renderWithAuth('/admin/keywords', admin())

    const form = await screen.findByRole('form', { name: 'Community Verification' })
    const disputes = within(form).getByRole('spinbutton', { name: 'Disputes needed' })
    expect(disputes).toHaveValue(3)
    expect(form).toHaveTextContent(/critical reports are never hidden/i)

    await user.clear(disputes)
    await user.type(disputes, '5')
    await user.click(within(form).getByRole('button', { name: 'Save Thresholds' }))

    expect(adminApi.updateThresholds).toHaveBeenCalledWith({
      min_confirms: 3,
      min_disputes: 5,
      dominance_ratio: 2,
      similar_radius_m: 150,
      similar_window_hours: 24,
    })
    expect(await within(form).findByRole('status')).toHaveTextContent(/re-evaluated/i)
  })

  it('edits the similar report radius and time window', async () => {
    vi.mocked(adminApi.fetchKeywords).mockResolvedValue([])
    const user = userEvent.setup()
    renderWithAuth('/admin/keywords', admin())

    const form = await screen.findByRole('form', { name: 'Community Verification' })
    const radius = within(form).getByRole('spinbutton', { name: /Similar report radius/ })
    const window = within(form).getByRole('spinbutton', { name: /Similar report time window/ })
    expect(radius).toHaveValue(150)
    expect(radius).toHaveAttribute('min', '50')
    expect(radius).toHaveAttribute('max', '1000')
    expect(window).toHaveValue(24)
    expect(window).toHaveAttribute('max', '72')

    await user.clear(radius)
    await user.type(radius, '300')
    await user.clear(window)
    await user.type(window, '12')
    await user.click(within(form).getByRole('button', { name: 'Save Thresholds' }))
    expect(adminApi.updateThresholds).toHaveBeenCalledWith(
      expect.objectContaining({ similar_radius_m: 300, similar_window_hours: 12 }),
    )
  })
})

describe('Possible duplicates on the admin report page', () => {
  it('lists similar reports with their description and a link to each', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail())
    vi.mocked(adminApi.fetchPossibleDuplicates).mockResolvedValue([
      {
        id: 'r2',
        categories: ['fire'],
        description: 'Makapal na usok malapit sa palengke.',
        status: 'routed',
        review_status: 'accepted',
        community_status: 'pending',
        is_critical: true,
        barangay_name: 'Dita',
        distance_m: 60,
        created_at: new Date().toISOString(),
      },
    ])
    renderWithAuth('/admin/command/r1', admin())

    const card = await screen.findByRole('region', { name: 'Possible Duplicates' })
    expect(await within(card).findByText('Makapal na usok malapit sa palengke.')).toBeInTheDocument()
    expect(adminApi.fetchPossibleDuplicates).toHaveBeenCalledWith('r1')
    expect(within(card).getByText(/60 m away · Dita/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Open Report' })).toHaveAttribute('href', '/admin/command/r2')
  })

  it('says when there are no similar reports', async () => {
    vi.mocked(adminApi.fetchAdminReport).mockResolvedValue(detail())
    vi.mocked(adminApi.fetchPossibleDuplicates).mockResolvedValue([])
    renderWithAuth('/admin/command/r1', admin())
    const card = await screen.findByRole('region', { name: 'Possible Duplicates' })
    expect(await within(card).findByText('No similar reports nearby.')).toBeInTheDocument()
  })
})
