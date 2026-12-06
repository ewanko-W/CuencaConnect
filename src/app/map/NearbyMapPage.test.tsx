import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import * as reportsApi from '../../lib/reports/api'
import type { MapReport, SensitiveCount } from '../../lib/reports/types'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return { ...actual, fetchNearbyReports: vi.fn(), castVote: vi.fn() }
})

const road: MapReport = {
  kind: 'report',
  id: 'r1',
  categories: ['road'],
  status: 'routed',
  is_sensitive: false,
  is_critical: false,
  community_status: 'pending',
  barangay_id: 6,
  barangay_name: 'Dita',
  lat: 13.91,
  lng: 121.05,
  reported_date: '2026-11-30',
  reported_hour: 9,
  confirm_count: 1,
  dispute_count: 0,
  my_vote: null,
  is_mine: false,
}
const count: SensitiveCount = {
  kind: 'sensitive_count',
  barangay_id: 9,
  barangay_name: 'Ibabao',
  lat: null,
  lng: null,
  sensitive_count: 2,
}

describe('Reports in My Barangays', () => {
  it('lists reports with barangay and time, and sensitive reports only as a count', async () => {
    vi.mocked(reportsApi.fetchNearbyReports).mockResolvedValue([road, count])
    const user = userEvent.setup()
    renderWithAuth('/app/map', authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) }))

    expect(await screen.findByRole('heading', { name: '3 Report(s)' })).toBeInTheDocument()
    expect(reportsApi.fetchNearbyReports).toHaveBeenCalledWith()
    const hidden = screen.getByRole('list', { name: 'Medical and crime reports (details hidden)' })
    expect(within(hidden).getByRole('listitem')).toHaveTextContent(
      '2 medical or crime report(s) in Ibabao. Details are hidden to protect the people involved.',
    )
    const item = screen.getByRole('button', { name: /Road.*Dita · Nov 30, 2026, around 9 AM/ })
    await user.click(item)
    expect(screen.getByRole('article', { name: 'Road, Bridge, or Drainage report' })).toHaveTextContent('Have you seen this?')
    const hint = screen.getByText(/Follow more barangays in your/)
    expect(within(hint).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/app/profile')
  })

  it('shows the barangay rule when a vote is refused', async () => {
    vi.mocked(reportsApi.fetchNearbyReports).mockResolvedValue([road])
    vi.mocked(reportsApi.castVote).mockRejectedValue(
      new Error('You can confirm or dispute only reports in your barangay or the barangays you follow.'),
    )
    const user = userEvent.setup()
    renderWithAuth('/app/map', authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) }))
    await user.click(await screen.findByRole('button', { name: /Road.*Dita/ }))
    await user.click(screen.getByRole('button', { name: /Confirm/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You can confirm or dispute only reports in your barangay or the barangays you follow.',
    )
  })
})
