import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import * as directoryApi from '../../lib/directory/api'
import { authAs, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/directory/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/directory/api')>()
  return {
    ...actual,
    fetchOffices: vi.fn(async () => [
      { id: 2, code: 'BFP', name: 'Bureau of Fire Protection - Cuenca', hotline: '(043) 000-0002', contact_info: null },
      { id: 1, code: 'MDRRMO', name: 'Municipal Disaster Risk Reduction and Management Office', hotline: null, contact_info: 'Municipal Hall' },
    ]),
    fetchDirectoryContacts: vi.fn(async () => []),
  }
})

const fetchOffices = vi.mocked(directoryApi.fetchOffices)
const fetchDirectoryContacts = vi.mocked(directoryApi.fetchDirectoryContacts)

afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('DirectoryPage', () => {
  it('is available to unverified residents and offers one-tap calling', async () => {
    renderWithAuth('/app/directory', authAs('resident'))
    expect(await screen.findByRole('link', { name: 'Call Bureau of Fire Protection - Cuenca' })).toHaveAttribute(
      'href',
      'tel:0430000002',
    )
    expect(screen.getByRole('link', { name: /national emergency hotline/i })).toHaveAttribute('href', 'tel:911')
    expect(screen.getByText('No hotline listed')).toBeInTheDocument()
    // No other contacts: the section is not shown.
    expect(screen.queryByRole('heading', { name: 'Other Contacts' })).not.toBeInTheDocument()
  })

  it('shows the values an admin saved, with the new hotline still tappable', async () => {
    fetchOffices.mockResolvedValueOnce([
      {
        id: 2,
        code: 'BFP',
        name: 'BFP Cuenca Fire Station',
        hotline: '(043) 000-0222',
        handles_type: 'emergency',
        contact_info: 'Beside the Municipal Hall',
        office_hours: null,
      },
    ])
    renderWithAuth('/app/directory', authAs('resident'))
    expect(await screen.findByText('BFP Cuenca Fire Station')).toBeInTheDocument()
    expect(screen.getByText('Beside the Municipal Hall')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call BFP Cuenca Fire Station' })).toHaveAttribute('href', 'tel:0430000222')
    expect(screen.queryByText('Bureau of Fire Protection - Cuenca')).not.toBeInTheDocument()
  })

  it('lists other contacts below the offices with tappable numbers', async () => {
    fetchDirectoryContacts.mockResolvedValueOnce([
      {
        id: 'c1',
        name: 'Sample District Hospital',
        category: 'health',
        phone: '+63 43 000 0102',
        address: 'Sample address, Batangas',
        is_active: true,
        sort_order: 10,
      },
    ])
    renderWithAuth('/app/directory', authAs('resident'))
    const list = await screen.findByRole('list', { name: 'Other contacts' })
    expect(screen.getByRole('heading', { name: 'Other Contacts' })).toBeInTheDocument()
    expect(within(list).getByText('Sample District Hospital')).toBeInTheDocument()
    expect(within(list).getByText(/Health/)).toBeInTheDocument()
    expect(within(list).getByText('Sample address, Batangas')).toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Call Sample District Hospital' })).toHaveAttribute('href', 'tel:+63430000102')
    // Offices come first: the contacts list follows the offices list in the page.
    const offices = screen.getByRole('list', { name: 'Municipal offices' })
    expect(offices.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the contacts in Filipino', async () => {
    await i18n.changeLanguage('fil')
    fetchDirectoryContacts.mockResolvedValueOnce([
      { id: 'c2', name: 'Barangay Hall Hotline (Sample)', category: 'barangay', phone: '0900 000 0101', address: null, is_active: true, sort_order: 30 },
    ])
    renderWithAuth('/app/directory', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Iba Pang Contact' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Tawagan ang Barangay Hall Hotline (Sample)' })).toHaveAttribute('href', 'tel:09000000101')
  })
})
