import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { IncidentCard } from '../../app/map/NearbyMapPage'
import type { MapReport } from '../../lib/reports/types'
import { CommunityBadge } from './CommunityBadge'

vi.mock('../map/BaseMap', () => ({ BaseMap: () => null }))
vi.mock('../../lib/reports/api', () => ({ castVote: vi.fn(), withdrawVote: vi.fn(), fetchNearbyReports: vi.fn() }))

const base: MapReport = {
  kind: 'report',
  id: 'r1',
  categories: ['fire'],
  status: 'routed',
  is_sensitive: false,
  barangay_id: 6,
  barangay_name: 'Dita',
  lat: 13.91,
  lng: 121.05,
  reported_date: '2026-11-30',
  reported_hour: 15,
  confirm_count: 0,
  dispute_count: 4,
  my_vote: null,
  is_mine: false,
  is_critical: true,
  community_status: 'disputed',
}

describe('CommunityBadge', () => {
  it('labels confirmed and disputed reports and hides pending by default', () => {
    const { rerender, container } = render(<CommunityBadge status="confirmed" />)
    expect(screen.getByText('Community-confirmed')).toBeInTheDocument()
    rerender(<CommunityBadge status="disputed" />)
    expect(screen.getByText('Disputed')).toBeInTheDocument()
    rerender(<CommunityBadge status="pending" />)
    expect(container).toBeEmptyDOMElement()
    rerender(<CommunityBadge status="pending" showPending />)
    expect(screen.getByText('Awaiting confirmation')).toBeInTheDocument()
  })
})

describe('IncidentCard (reports in my barangays)', () => {
  it('keeps a disputed critical report visible and explains why', () => {
    render(<IncidentCard report={base} onVote={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText('Critical')).toBeInTheDocument()
    expect(screen.getByText('Disputed')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/stays visible because it may be an emergency/i)
  })

  it('shows no emergency note for routine reports', () => {
    render(
      <IncidentCard
        report={{ ...base, categories: ['road'], is_critical: false, community_status: 'confirmed', confirm_count: 3, dispute_count: 0 }}
        onVote={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.queryByText('Critical')).not.toBeInTheDocument()
    expect(screen.getByText('Community-confirmed')).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('shows the barangay and day, with the hour only for non-sensitive reports', () => {
    const { rerender } = render(<IncidentCard report={base} onVote={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByText(/Dita · Nov 30, 2026, around 3 PM/)).toBeInTheDocument()
    rerender(
      <IncidentCard
        report={{ ...base, categories: ['medical'], is_sensitive: true, reported_hour: null }}
        onVote={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByText('Dita · Nov 30, 2026')).toBeInTheDocument()
    expect(screen.getByText('Exact location hidden (sensitive report).')).toBeInTheDocument()
  })
})
