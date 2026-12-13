import { screen, waitFor, within } from '@testing-library/react'
import i18n from '../../i18n'
import { describe, expect, it, vi } from 'vitest'
import * as reportsApi from '../../lib/reports/api'
import type { ReportDetail } from '../../lib/reports/types'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return { ...actual, fetchReportDetail: vi.fn() }
})
vi.mock('../../lib/directory/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/directory/api')>()
  return {
    ...actual,
    fetchOffices: vi.fn(async () => [
      { id: 2, code: 'BFP', name: 'Bureau of Fire Protection - Cuenca', hotline: '(043) 000-0002', handles_type: 'emergency', contact_info: null, office_hours: null },
    ]),
  }
})

const resident = () =>
  authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })

function detail(overrides: Partial<ReportDetail> = {}): ReportDetail {
  return {
    id: 'r1',
    report_type: 'emergency',
    categories: ['flood', 'accident'],
    description: 'Flooded road near the chapel.',
    status: 'in_progress',
    created_at: '2026-11-27T01:00:00Z',
    updated_at: '2026-11-27T03:00:00Z',
    confirm_count: 2,
    dispute_count: 0,
    lat: 13.91,
    lng: 121.05,
    location_source: 'gps',
    events: [
      { status: 'submitted', note: null, created_at: '2026-11-27T01:00:00Z' },
      { status: 'routed', note: 'Sent to MDRRMO, Municipal Engineering Office.', created_at: '2026-11-27T02:00:00Z' },
    ],
    photoUrls: [],
    videoUrl: null,
    offices: [
      { name: 'Municipal Disaster Risk Reduction and Management Office', status: 'new' },
      { name: 'Municipal Engineering Office', status: 'in_progress' },
    ],
    review_reason: null,
    is_critical: false,
    ...overrides,
  }
}

describe('ReportDetailPage', () => {
  it('shows the overall status and each office with its own status', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(detail())
    renderWithAuth('/app/reports/r1', resident())

    const offices = await screen.findByRole('region', { name: 'Offices Working on It' })
    const items = within(offices).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Municipal Disaster Risk Reduction and Management Office')
    expect(items[0]).toHaveTextContent('Sent')
    expect(items[1]).toHaveTextContent('Municipal Engineering Office')
    expect(items[1]).toHaveTextContent('In Progress')
    expect(screen.getByRole('list', { name: 'Report status timeline' })).toHaveTextContent(
      'Sent to MDRRMO, Municipal Engineering Office.',
    )
  })

  it('shows the reason when the report was not accepted', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(
      detail({ status: 'rejected', offices: [], review_reason: 'Not an incident the municipality handles.' }),
    )
    renderWithAuth('/app/reports/r1', resident())
    expect(await screen.findByText('Reason: Not an incident the municipality handles.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Offices Working on It' })).not.toBeInTheDocument()
  })

  it('shows the report type', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(detail())
    renderWithAuth('/app/reports/r1', resident())
    const header = (await screen.findByRole('heading', { level: 1 })).closest('header') as HTMLElement
    expect(within(header).getByText('Emergency')).toHaveClass('badge--type-emergency')
  })

  it('tells the resident to call a hotline when a community issue was marked urgent', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(
      detail({ report_type: 'community_issue', categories: ['utilities'], is_critical: true, status: 'submitted', offices: [] }),
    )
    renderWithAuth('/app/reports/r1', resident())
    const advice = await screen.findByRole('alert')
    expect(advice).toHaveTextContent('Your report was marked as urgent. If this is an emergency, call a hotline now.')
    expect(within(advice).getByRole('link', { name: /National Emergency Hotline, 911/ })).toHaveAttribute('href', 'tel:911')
    expect(await within(advice).findByRole('link', { name: /Call Bureau of Fire Protection/ })).toHaveAttribute(
      'href',
      'tel:0430000002',
    )
    expect(screen.getByText('Community Issue')).toBeInTheDocument()
  })

  it('shows no urgent advice for an emergency report or a closed community issue', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(detail({ is_critical: true }))
    const first = renderWithAuth('/app/reports/r1', resident())
    await screen.findByRole('region', { name: 'Offices Working on It' })
    expect(screen.queryByText(/marked as urgent/)).not.toBeInTheDocument()
    first.unmount()

    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(
      detail({ report_type: 'community_issue', categories: ['utilities'], is_critical: true, status: 'resolved' }),
    )
    renderWithAuth('/app/reports/r1', resident())
    await screen.findByRole('region', { name: 'Offices Working on It' })
    expect(screen.queryByText(/marked as urgent/)).not.toBeInTheDocument()
  })

  it('shows the reclassification note in the resident\'s language', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(
      detail({
        events: [
          { status: 'submitted', note: null, created_at: '2026-11-27T01:00:00Z' },
          { status: 'submitted', note: 'Moved to Emergency Reports.', created_at: '2026-11-27T01:30:00Z' },
        ],
      }),
    )
    await i18n.changeLanguage('fil')
    try {
      renderWithAuth('/app/reports/r1', resident())
      await waitFor(() =>
        expect(document.querySelector('.timeline')).toHaveTextContent('Inilipat sa mga Ulat ng Emergency.'),
      )
    } finally {
      await i18n.changeLanguage('en')
    }
  })

  it('shows the reporter privacy note once, under the report status', async () => {
    vi.mocked(reportsApi.fetchReportDetail).mockResolvedValue(detail())
    renderWithAuth('/app/reports/r1', resident())
    const timeline = await screen.findByRole('list', { name: 'Report status timeline' })
    const notes = screen.getAllByText(/Only the municipal administrator can see who sent this report\./)
    expect(notes).toHaveLength(1)
    const note = notes[0].closest('p') as HTMLElement
    expect(note).toHaveClass('privacy-note')
    // In the Status card, after the timeline.
    expect(timeline.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.closest('section')).toBe(timeline.closest('section'))
  })
})
