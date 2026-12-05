import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import * as reportsApi from '../../lib/reports/api'
import type { ReportDetail } from '../../lib/reports/types'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return { ...actual, fetchReportDetail: vi.fn() }
})

const resident = () =>
  authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })

function detail(overrides: Partial<ReportDetail> = {}): ReportDetail {
  return {
    id: 'r1',
    categories: ['flood', 'road'],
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
})
