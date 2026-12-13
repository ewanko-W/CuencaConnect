import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as reportsApi from '../../lib/reports/api'
import { deleteDraft, listDrafts, resetOutboxConnection } from '../../lib/reports/outbox'
import * as similarApi from '../../lib/reports/similar'
import { flushTiming, refreshTiming, resetTimingForTests, type TimingRow } from '../../lib/timing/logger'
import type { SimilarReport } from '../../lib/reports/types'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../components/map/LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 13.9101, lng: 121.0502 })}>
      Place test pin
    </button>
  ),
}))
vi.mock('../../lib/reports/similar', () => ({ fetchSimilarReports: vi.fn() }))
vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return {
    ...actual,
    sendReport: vi.fn(async () => 'new-report'),
    castVote: vi.fn(async () => ({ confirm_count: 2, dispute_count: 0, my_vote: 'confirm' })),
  }
})

const verifiedResident = () =>
  authAs('resident', { profile: makeProfile('resident', { id: 'user-resident', verification_status: 'approved' }) })

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const FLOOD: SimilarReport = {
  id: 's1',
  main_category: 'flood',
  status: 'routed',
  community_status: 'pending',
  distance_m: 80,
  created_at: minutesAgo(25),
  barangay_name: null,
  is_sensitive: false,
  can_confirm: true,
  my_vote: null,
}

const similar = vi.mocked(similarApi.fetchSimilarReports)
const send = vi.mocked(reportsApi.sendReport)
const castVote = vi.mocked(reportsApi.castVote)

async function fillReport(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Place test pin' }))
  await user.click(screen.getByRole('checkbox', { name: /flood/i }))
  await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Knee-deep flood water near the chapel.')
}

const card = () => screen.findByRole('region', { name: 'A Similar Report May Already Exist' }, { timeout: 3000 })

describe('similar report warning', () => {
  beforeEach(async () => {
    resetOutboxConnection()
    for (const d of await listDrafts('user-resident')) await deleteDraft(d.clientUuid)
    similar.mockResolvedValue([FLOOD])
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
  })

  it('appears with the category, distance, time, and status, using the pin, categories, and barangay', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    const warning = await card()
    expect(similar).toHaveBeenLastCalledWith({ lat: 13.9101, lng: 121.0502, categories: ['flood'], barangayId: 6 })
    const item = within(warning).getByRole('listitem')
    expect(item).toHaveTextContent('Flood')
    expect(item).toHaveTextContent('About 80 m away · 25 min ago')
    expect(within(item).getByText('Sent to office')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send Report' })).not.toBeInTheDocument()
  })

  it('confirms the existing report instead, without sending the new one', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    await user.click(within(await card()).getByRole('button', { name: 'Confirm This Report Instead' }))
    expect(castVote).toHaveBeenCalledWith('s1', 'confirm')
    expect(await screen.findByRole('heading', { name: 'Your Confirmation Was Counted' })).toBeInTheDocument()
    expect(screen.getByText(/Your report was not sent/)).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })

  it('sends the report anyway and records that the warning was shown', async () => {
    const user = userEvent.setup()
    const { router } = renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    await user.click(within(await card()).getByRole('button', { name: 'Send My Report Anyway' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0]).toMatchObject({ reportType: 'emergency', categories: ['flood'], similarWarningShown: true })
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/reports/new-report'))
  })

  it('shows the database message when the confirmation is refused, and still allows sending', async () => {
    castVote.mockRejectedValueOnce(
      new Error('You can confirm or dispute only reports in your barangay or the barangays you follow.'),
    )
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    const warning = await card()
    await user.click(within(warning).getByRole('button', { name: 'Confirm This Report Instead' }))
    expect(await within(warning).findByRole('alert')).toHaveTextContent(/only reports in your barangay/)
    expect(within(warning).getByRole('button', { name: 'Send My Report Anyway' })).toBeEnabled()
    expect(send).not.toHaveBeenCalled()
  })

  it('hides the confirm choice when the vote rule does not allow it', async () => {
    similar.mockResolvedValue([
      { ...FLOOD, id: 's2', can_confirm: false },
      { ...FLOOD, id: 's3', distance_m: 120, my_vote: 'confirm' },
    ])
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    const warning = await card()
    expect(within(warning).getAllByRole('listitem')).toHaveLength(2)
    expect(within(warning).queryByRole('button', { name: 'Confirm This Report Instead' })).not.toBeInTheDocument()
    expect(within(warning).getByText('You already confirmed this report.')).toBeInTheDocument()
    expect(within(warning).getByRole('button', { name: 'Send My Report Anyway' })).toBeInTheDocument()
  })

  it('shows only the category and barangay for medical and crime reports', async () => {
    similar.mockResolvedValue([
      { ...FLOOD, id: 's4', main_category: 'medical', is_sensitive: true, barangay_name: 'Dita', distance_m: null, status: null, community_status: null, created_at: null },
    ])
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    const item = within(await card()).getByRole('listitem')
    expect(item).toHaveTextContent('Medical')
    expect(item).toHaveTextContent('In Dita')
    expect(item).not.toHaveTextContent(/m away|ago/)
  })

  it('sends normally, without the flag, when there is no similar report', async () => {
    similar.mockResolvedValue([])
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)
    await waitFor(() => expect(similar).toHaveBeenCalled(), { timeout: 3000 })

    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0]).toMatchObject({ similarWarningShown: false })
  })

  it('never blocks sending while the check is slow, or when it fails', async () => {
    similar.mockReturnValue(new Promise(() => {}))
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)

    const sendButton = screen.getByRole('button', { name: 'Send Report' })
    expect(sendButton).toBeEnabled()
    await user.click(sendButton)
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0]).toMatchObject({ similarWarningShown: false })
  })

  it('skips the check silently when it fails', async () => {
    similar.mockRejectedValue(new Error('Failed to fetch'))
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)
    await waitFor(() => expect(similar).toHaveBeenCalled(), { timeout: 3000 })

    expect(screen.queryByRole('region', { name: 'A Similar Report May Already Exist' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send Report' })).toBeEnabled()
  })

  it('skips the check when offline (the draft is saved, not checked)', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)
    await new Promise((resolve) => setTimeout(resolve, 900))

    expect(similar).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    expect(await screen.findByRole('heading', { name: /saved on this device/i })).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()
  })

  it('timing log: records the tap and the outcome for the same report (testing only)', async () => {
    const rows: TimingRow[] = []
    resetTimingForTests({ readEnabled: async () => true, serverNow: async () => Date.now(), log: async (row) => void rows.push(row) })
    await refreshTiming()
    similar.mockResolvedValue([])
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await fillReport(user)
    await waitFor(() => expect(similar).toHaveBeenCalled(), { timeout: 3000 })
    const before = Date.now()
    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    await flushTiming()
    resetTimingForTests()

    const clientUuid = send.mock.calls[0][0].clientUuid
    expect(rows.map((r) => [r.p_event, r.p_client_ref, r.p_subject_id, r.p_report_type])).toEqual([
      ['report_send_tapped', clientUuid, null, 'emergency'],
      ['report_sent', clientUuid, 'new-report', 'emergency'],
    ])
    expect(Date.parse(rows[0].p_client_at)).toBeGreaterThanOrEqual(before - 1000)
  })
})
