import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as timingApi from '../../lib/timing/adminApi'
import type { TimingEventRow } from '../../lib/timing/analysis'
import * as csv from '../../lib/timing/csv'
import { authAs, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/admin/critical', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/admin/critical')>()
  return { ...actual, fetchUnseenCritical: vi.fn(async () => []), subscribeToCriticalChanges: vi.fn(() => () => {}) }
})
vi.mock('../../lib/timing/adminApi', () => ({
  fetchTimingSettings: vi.fn(),
  setTimingLogEnabled: vi.fn(async () => {}),
  fetchTimingEvents: vi.fn(),
  clearTimingLog: vi.fn(async () => 12),
  fetchGpsTestReports: vi.fn(async () => [
    { report_id: 'rep-a', report_type: 'emergency', created_at: '2026-12-10T02:00:00Z', device_label: 'Phone A', network: 'wifi', lat: 13.9, lng: 121.05, gps_accuracy_m: 5, location_source: 'gps', barangay_name: 'Dita' },
  ]),
}))
vi.mock('../../lib/timing/csv', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/timing/csv')>()
  return { ...actual, downloadCsv: vi.fn() }
})

const at = (ms: number) => new Date(Date.parse('2026-12-10T02:00:00Z') + ms).toISOString()
const row = (id: number, partial: Partial<TimingEventRow>): TimingEventRow => ({
  id,
  subject_type: 'report',
  subject_id: null,
  client_ref: null,
  event: 'report_send_tapped',
  client_at: null,
  server_at: at(0),
  round_trip_ms: 60,
  device_label: null,
  network: 'unknown',
  queued_offline: false,
  user_role: 'resident',
  details: null,
  ...partial,
})
const EVENTS = [
  row(1, { event: 'report_send_tapped', client_ref: 'ref-a', client_at: at(0), device_label: 'Phone A', network: 'wifi' }),
  row(2, { event: 'report_stored', subject_id: 'rep-a', client_ref: 'ref-a', server_at: at(700), user_role: null, report_type: 'emergency' }),
  row(3, { event: 'report_sent', subject_id: 'rep-a', client_ref: 'ref-a', client_at: at(900) }),
  row(4, { event: 'report_shown_on_dashboard', subject_id: 'rep-a', client_at: at(1900), user_role: 'admin' }),
  row(5, { event: 'report_send_tapped', client_ref: 'ref-b', client_at: at(5000), device_label: 'Phone A', network: 'wifi' }),
  row(6, { event: 'report_stored', subject_id: 'rep-b', client_ref: 'ref-b', server_at: at(5900), user_role: null, report_type: 'community_issue' }),
  row(7, { event: 'report_sent', subject_id: 'rep-b', client_ref: 'ref-b', client_at: at(6000) }),
  // Clock correction was off for this admin device: the interval is negative.
  row(8, { event: 'report_shown_on_dashboard', subject_id: 'rep-b', client_at: at(5800), user_role: 'admin' }),
]

const settings = (on: boolean) => ({ timing_log_enabled: on, updated_at: '2026-12-10T01:00:00Z' })

describe('Test Timing Log page', () => {
  beforeEach(() => {
    vi.mocked(timingApi.fetchTimingSettings).mockResolvedValue(settings(false))
    vi.mocked(timingApi.fetchTimingEvents).mockResolvedValue(EVENTS)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })
  afterEach(() => vi.clearAllMocks())

  it('is in the admin navigation and highlighted when open', async () => {
    renderWithAuth('/admin/timing', authAs('admin'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Test Timing Log' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Timing Log' })).toHaveAttribute('aria-current', 'page')
  })

  it('turns the log on', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/timing', authAs('admin'))
    expect(await screen.findByRole('heading', { name: 'Timing Log Is Off' })).toBeInTheDocument()
    vi.mocked(timingApi.fetchTimingSettings).mockResolvedValue(settings(true))
    await user.click(screen.getByRole('button', { name: 'Turn On Timing Log' }))
    expect(timingApi.setTimingLogEnabled).toHaveBeenCalledWith(true)
    expect(await screen.findByRole('heading', { name: 'Timing Log Is On' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('The timing log is on.')
  })

  it('clears the log after confirmation', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/timing', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Clear Log' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(timingApi.clearTimingLog).toHaveBeenCalled()
    expect(await screen.findByRole('status')).toHaveTextContent('12 timing events deleted.')
  })

  it('shows the summary, transmission, and report tables with intervals', async () => {
    renderWithAuth('/admin/timing', authAs('admin'))
    const summary = await screen.findByRole('region', { name: 'Summary of Times' })
    await waitFor(() => expect(within(summary).getAllByRole('row').length).toBeGreaterThan(1))
    const sendToStored = within(summary).getAllByRole('row').find((r) => r.textContent?.startsWith('Send to StoredAll Networks'))!
    // 0.7 s and 0.9 s: n 2, mean 0.800, SD 0.141, min 0.700, max 0.900
    expect(within(sendToStored).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      'All Networks', '2', '0.800 s', '0.141 s', '0.700 s', '0.900 s',
    ])

    const transmission = screen.getByRole('region', { name: 'Data Transmission' })
    const wifi = within(transmission).getByRole('row', { name: /^Wi-Fi/ })
    expect(within(wifi).getAllByRole('cell').map((c) => c.textContent)).toEqual([
      '2', '2', '0', '0', '0', '0', '100.0%', '28 more trials needed',
    ])

    const reports = screen.getByRole('region', { name: 'Report Times' })
    const rows = within(reports).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Phone A')
    expect(rows[0]).toHaveTextContent('0.700 s')
    expect(rows[0]).toHaveTextContent('1.200 s')
    expect(within(rows[1]).getByText(/Negative interval/)).toBeInTheDocument()
  })

  it('exports each table and the GPS test reports as CSV', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/timing', authAs('admin'))
    const reports = await screen.findByRole('region', { name: 'Report Times' })
    await waitFor(() => expect(within(reports).getAllByRole('row').length).toBe(3))
    await user.click(within(reports).getByRole('button', { name: 'Export CSV' }))
    const [fileName, content] = vi.mocked(csv.downloadCsv).mock.calls[0]
    expect(fileName).toMatch(/^cuencaconnect-timing-reports-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(content.split('\r\n')).toHaveLength(4) // header, 2 trials, final line break

    await user.click(screen.getByRole('button', { name: 'Export GPS Test Reports' }))
    await waitFor(() => expect(csv.downloadCsv).toHaveBeenCalledTimes(2))
    const [gpsName, gpsContent] = vi.mocked(csv.downloadCsv).mock.calls[1]
    expect(gpsName).toMatch(/gps-reports/)
    expect(gpsContent).toContain('reference_lat,reference_lng')
    expect(gpsContent).toContain('rep-a,emergency,2026-12-10T02:00:00Z,Phone A,wifi,13.9,121.05,5,gps,Dita,,')
  })

  it('filters the report tables by report type and writes the type in the CSV files', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/timing', authAs('admin'))
    const reports = await screen.findByRole('region', { name: 'Report Times' })
    await waitFor(() => expect(within(reports).getAllByRole('row')).toHaveLength(3))
    expect(within(reports).getByText('Emergency')).toBeInTheDocument()
    expect(within(reports).getByText('Community Issue')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Report type' }), 'community_issue')
    expect(within(reports).getAllByRole('row')).toHaveLength(2) // header and the community issue
    expect(within(reports).queryByText('Emergency')).not.toBeInTheDocument()

    await user.click(within(reports).getByRole('button', { name: 'Export CSV' }))
    const [, content] = vi.mocked(csv.downloadCsv).mock.calls.at(-1)!
    expect(content.split('\r\n')[0]).toContain('trial,report_id,report_type,')
    expect(content).toContain('rep-b,community_issue,')
    expect(content).not.toContain('rep-a')

    const summary = screen.getByRole('region', { name: 'Summary of Times' })
    await user.click(within(summary).getByRole('button', { name: 'Export CSV' }))
    const [, summaryContent] = vi.mocked(csv.downloadCsv).mock.calls.at(-1)!
    expect(summaryContent).toContain('community_issue,send_to_stored,all,1,')
  })
})
