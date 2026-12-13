import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as directoryApi from '../../lib/directory/api'
import type { Office } from '../../lib/directory/api'
import * as reportsApi from '../../lib/reports/api'
import { deleteDraft, listDrafts, resetOutboxConnection } from '../../lib/reports/outbox'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../components/map/LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 13.9101, lng: 121.0502 })}>
      Place test pin
    </button>
  ),
}))
vi.mock('../../lib/reports/similar', () => ({ fetchSimilarReports: vi.fn(async () => []) }))
vi.mock('../../lib/reports/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/reports/api')>()
  return { ...actual, sendReport: vi.fn(async () => 'new-report'), fetchReportDetail: vi.fn() }
})
vi.mock('../../lib/directory/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/directory/api')>()
  return { ...actual, fetchOffices: vi.fn() }
})

const office = (overrides: Partial<Office>): Office => ({
  id: 1,
  code: 'MDRRMO',
  name: 'Municipal Disaster Risk Reduction and Management Office',
  hotline: '(043) 000-0001',
  handles_type: 'emergency',
  contact_info: null,
  office_hours: null,
  ...overrides,
})
const OFFICES: Office[] = [
  office({}),
  office({ id: 2, code: 'BFP', name: 'Bureau of Fire Protection - Cuenca', hotline: '(043) 000-0002' }),
  office({ id: 3, code: 'PNP', name: 'Philippine National Police - Cuenca', hotline: null }),
  office({ id: 5, code: 'MEO', name: 'Municipal Engineering Office', hotline: '(043) 000-0005', handles_type: 'community_issue' }),
]

const verifiedResident = () =>
  authAs('resident', { profile: makeProfile('resident', { id: 'user-resident', verification_status: 'approved' }) })
const send = vi.mocked(reportsApi.sendReport)
const fetchOffices = vi.mocked(directoryApi.fetchOffices)

const categoryNames = () =>
  screen.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent?.trim())

beforeEach(async () => {
  resetOutboxConnection()
  for (const d of await listDrafts('user-resident')) await deleteDraft(d.clientUuid)
  fetchOffices.mockResolvedValue(OFFICES)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('Emergency Report form (/app/report/emergency)', () => {
  it('offers only the emergency categories', async () => {
    renderWithAuth('/app/report/emergency', verifiedResident())
    expect(await screen.findByRole('heading', { level: 1, name: 'Report an Emergency' })).toBeInTheDocument()
    expect(categoryNames()).toEqual([
      'Fire',
      'Flood or Landslide',
      'Medical Emergency',
      'Road Accident',
      'Crime or Peace and Order',
      'Other Emergency',
    ])
  })

  it('lists 911 and the emergency offices\' hotlines as one-tap calls (not other offices)', async () => {
    renderWithAuth('/app/report/emergency', verifiedResident())
    const section = await screen.findByRole('region', { name: 'Call a Hotline' })
    await within(section).findByRole('link', { name: /Call Bureau of Fire Protection/ })
    const calls = within(section)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('tel:'))
      .map((link) => link.getAttribute('href'))
    // MDRRMO and BFP have hotlines; the PNP has none here; the MEO handles community issues.
    expect(calls).toEqual(['tel:911', 'tel:0430000001', 'tel:0430000002'])
    expect(within(section).getByRole('link', { name: 'See All Hotlines' })).toHaveAttribute('href', '/app/directory')
  })

  it('keeps 911 and the hotline list when the offices cannot be loaded', async () => {
    fetchOffices.mockRejectedValue(new Error('Failed to fetch'))
    renderWithAuth('/app/report/emergency', verifiedResident())
    const section = await screen.findByRole('region', { name: 'Call a Hotline' })
    expect(await within(section).findByText(/Office hotlines could not be loaded/)).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: /National Emergency Hotline, 911/ })).toHaveAttribute('href', 'tel:911')
    expect(within(section).getByRole('link', { name: 'See All Hotlines' })).toBeInTheDocument()
  })

  it('links to the Community Issue form instead', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/report/emergency', verifiedResident())
    await user.click(await screen.findByRole('link', { name: 'Report a Community Issue Instead' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Report a Community Issue' })).toBeInTheDocument()
  })

  it('shows the hotlines even before the resident is verified', async () => {
    renderWithAuth('/app/report/emergency', authAs('resident'))
    expect(await screen.findByRole('region', { name: 'Call a Hotline' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /reporting requires a verified account/i })).toBeInTheDocument()
  })
})

describe('Community Issue form (/app/report/issue)', () => {
  it('offers only the community issue categories and points emergencies elsewhere', async () => {
    renderWithAuth('/app/report/issue', verifiedResident())
    expect(await screen.findByRole('heading', { level: 1, name: 'Report a Community Issue' })).toBeInTheDocument()
    expect(categoryNames()).toEqual([
      'Road, Bridge, or Drainage',
      'Streetlights and Public Utilities',
      'Garbage and Environment',
      'Health and Sanitation',
      'Other Community Issue',
    ])
    expect(screen.getByText(/For emergencies, use/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Report an Emergency' })).toHaveAttribute('href', '/app/report/emergency')
    expect(screen.getByRole('link', { name: 'hotline' })).toHaveAttribute('href', '/app/directory')
    expect(screen.queryByRole('region', { name: 'Call a Hotline' })).not.toBeInTheDocument()
  })

  it('warns not to name people when Health and Sanitation is chosen', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/report/issue', verifiedResident())
    await user.click(await screen.findByRole('checkbox', { name: /Health and Sanitation/ }))
    expect(screen.getByRole('note')).toHaveTextContent("Do not name people or describe anyone's illness.")
  })

  it('sends a community issue report with its type', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/report/issue', verifiedResident())
    await user.click(await screen.findByRole('button', { name: 'Place test pin' }))
    await user.click(screen.getByRole('checkbox', { name: /Streetlights/ }))
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Streetlight out near the court.')
    await user.click(screen.getByRole('button', { name: 'Send Report' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0]).toMatchObject({ reportType: 'community_issue', categories: ['utilities'] })
  })
})

describe('Reporter privacy note on both report forms', () => {
  const NOTE =
    'Your name is never shown to other residents or to responding offices. Only the municipal administrator can see who sent this report.'

  it.each(['/app/report/emergency', '/app/report/issue'])('%s shows the note with a lock icon next to Send', async (path) => {
    renderWithAuth(path, verifiedResident())
    const note = (await screen.findByText(NOTE)).closest('p') as HTMLElement
    expect(note).toHaveClass('privacy-note')
    expect(note.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    // Directly before the Send button.
    const send = screen.getByRole('button', { name: 'Send Report' })
    expect(note.nextElementSibling).toBe(send)
  })

  it('is shown in Filipino', async () => {
    const i18n = (await import('../../i18n')).default
    await i18n.changeLanguage('fil')
    try {
      renderWithAuth('/app/report/issue', verifiedResident())
      expect(
        await screen.findByText(/Ang administrador lamang ng munisipyo ang makakakita kung sino ang nagpadala ng ulat na ito\./),
      ).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage('en')
    }
  })
})
