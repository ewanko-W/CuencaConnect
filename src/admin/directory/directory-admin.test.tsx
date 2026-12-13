import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import * as adminApi from '../../lib/directory/adminApi'
import { validateContactEdit, validateOfficeEdit } from '../../lib/directory/adminApi'
import { authAs, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../components/admin/ReportsMap', () => ({ ReportsMap: () => null }))
vi.mock('../../lib/directory/adminApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/directory/adminApi')>()
  return {
    ...actual,
    fetchAllOffices: vi.fn(),
    fetchAllContacts: vi.fn(),
    updateOffice: vi.fn(),
    saveDirectoryContact: vi.fn(),
    setDirectoryContactActive: vi.fn(),
  }
})

const OFFICES: adminApi.AdminOffice[] = [
  { id: 2, code: 'BFP', name: 'Bureau of Fire Protection - Cuenca', hotline: '(043) 000-0002', contact_info: null, is_active: true, handles_type: 'emergency' },
  { id: 5, code: 'MEO', name: 'Municipal Engineering Office', hotline: null, contact_info: 'Municipal Hall, 2nd floor', is_active: false, handles_type: 'community_issue' },
]

const CONTACTS = [
  { id: 'c1', name: 'Sample District Hospital', category: 'health' as const, phone: '(043) 000-0102', address: 'Sample address', is_active: true, sort_order: 20 },
]

const updateOffice = vi.mocked(adminApi.updateOffice)
const saveDirectoryContact = vi.mocked(adminApi.saveDirectoryContact)
const setDirectoryContactActive = vi.mocked(adminApi.setDirectoryContactActive)

beforeEach(() => {
  vi.mocked(adminApi.fetchAllOffices).mockReset().mockResolvedValue(OFFICES)
  vi.mocked(adminApi.fetchAllContacts).mockReset().mockResolvedValue(CONTACTS)
  updateOffice.mockReset().mockResolvedValue(undefined)
  saveDirectoryContact.mockReset().mockResolvedValue('c-new')
  setDirectoryContactActive.mockReset().mockResolvedValue(undefined)
})

afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('/admin/directory', () => {
  it('is in the Civic Engagement sidebar group and highlighted', async () => {
    renderWithAuth('/admin/directory', authAs('admin'))
    const nav = await screen.findByRole('navigation', { name: 'Admin navigation' })
    const link = within(nav).getByRole('link', { name: 'Directory' })
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(link).toHaveAttribute('href', '/admin/directory')
  })

  it('lists offices with the code read-only and their status', async () => {
    renderWithAuth('/admin/directory', authAs('admin'))
    const table = await screen.findByRole('table', { name: 'Responding offices' })
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByText('BFP')).toBeInTheDocument()
    expect(within(rows[1]).getByText('(043) 000-0002')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Active')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Inactive')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Community Issue')).toBeInTheDocument()
    // The code is text, never an input.
    expect(within(table).queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('edits an office through update_office; code and type stay read-only', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/directory', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Edit Bureau of Fire Protection - Cuenca' }))
    const form = screen.getByRole('form', { name: 'Edit Office' })
    expect(within(form).getByText('BFP')).toBeInTheDocument()
    expect(within(form).getByText('Emergency')).toBeInTheDocument()
    expect(within(form).queryByLabelText('Code')).not.toBeInTheDocument()
    expect(within(form).queryByLabelText('Report Type')).not.toBeInTheDocument()

    const name = within(form).getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'BFP Cuenca Fire Station')
    const hotline = within(form).getByLabelText('Hotline')
    await user.clear(hotline)
    await user.type(hotline, '(043) 000-0222')
    await user.type(within(form).getByLabelText('Contact Information'), 'Beside the Municipal Hall')
    await user.click(within(form).getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(updateOffice).toHaveBeenCalledWith(2, {
        name: 'BFP Cuenca Fire Station',
        hotline: '(043) 000-0222',
        contact_info: 'Beside the Municipal Hall',
        is_active: true,
      }),
    )
    expect(await screen.findByText('Office saved.')).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Edit Office' })).not.toBeInTheDocument()
    expect(adminApi.fetchAllOffices).toHaveBeenCalledTimes(2)
  })

  it('shows the database refusal when an office with open reports is deactivated', async () => {
    updateOffice.mockRejectedValueOnce(new Error('This office still has open reports. Resolve, return, or remove them first.'))
    const user = userEvent.setup()
    renderWithAuth('/admin/directory', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Edit Bureau of Fire Protection - Cuenca' }))
    const form = screen.getByRole('form', { name: 'Edit Office' })
    const active = within(form).getByRole('switch', { name: /Active/ })
    expect(active).toBeChecked()
    await user.click(active)
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'This office still has open reports. Resolve, return, or remove them first.',
    )
    expect(updateOffice).toHaveBeenCalledWith(2, expect.objectContaining({ is_active: false }))
    // The form stays open so the admin can cancel.
    expect(screen.getByRole('form', { name: 'Edit Office' })).toBeInTheDocument()
  })

  it('checks the office fields before saving', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/directory', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Edit Bureau of Fire Protection - Cuenca' }))
    const form = screen.getByRole('form', { name: 'Edit Office' })
    const hotline = within(form).getByLabelText('Hotline')
    await user.clear(hotline)
    await user.type(hotline, 'call us')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(/Enter a phone number of at most 40 characters/)
    expect(updateOffice).not.toHaveBeenCalled()
  })

  it('adds a contact', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/directory', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Add Contact' }))
    const form = screen.getByRole('form', { name: 'Add Contact' })
    await user.type(within(form).getByLabelText('Name'), 'Municipal Hall Information Desk')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('Choose a category.')
    await user.selectOptions(within(form).getByLabelText('Category'), 'government')
    await user.type(within(form).getByLabelText('Phone'), '(043) 000-0101')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(saveDirectoryContact).toHaveBeenCalledWith(null, {
        name: 'Municipal Hall Information Desk',
        category: 'government',
        phone: '(043) 000-0101',
        address: '',
        sort_order: '30',
      }),
    )
    expect(await screen.findByText('Contact saved.')).toBeInTheDocument()
  })

  it('edits and deactivates a contact', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/directory', authAs('admin'))
    const table = await screen.findByRole('table', { name: 'Other contacts' })
    await user.click(within(table).getByRole('button', { name: 'Edit Sample District Hospital' }))
    const form = screen.getByRole('form', { name: 'Edit Contact' })
    expect(within(form).getByLabelText('Phone')).toHaveValue('(043) 000-0102')
    const phone = within(form).getByLabelText('Phone')
    await user.clear(phone)
    await user.type(phone, '(043) 000-0199')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveDirectoryContact).toHaveBeenCalledWith('c1', expect.objectContaining({ phone: '(043) 000-0199' })))

    await user.click(within(table).getByRole('button', { name: 'Deactivate Sample District Hospital' }))
    await waitFor(() => expect(setDirectoryContactActive).toHaveBeenCalledWith('c1', false))
    expect(await screen.findByText('Contact deactivated.')).toBeInTheDocument()
  })

  it('is shown in Filipino', async () => {
    await i18n.changeLanguage('fil')
    renderWithAuth('/admin/directory', authAs('admin'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Direktoryo' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mga Tumutugong Opisina' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Magdagdag ng Contact' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'I-deactivate ang Sample District Hospital' })).toBeInTheDocument()
  })
})

describe('directory validators', () => {
  it('mirror the database checks for offices', () => {
    const base = { name: 'Office', hotline: '', contact_info: '', is_active: true }
    expect(validateOfficeEdit(base)).toBeNull()
    expect(validateOfficeEdit({ ...base, name: ' X ' })).toBe('nameLength')
    expect(validateOfficeEdit({ ...base, hotline: '911' })).toBeNull()
    expect(validateOfficeEdit({ ...base, hotline: '1'.repeat(41) })).toBe('hotlineFormat')
    expect(validateOfficeEdit({ ...base, hotline: '0917-ABC' })).toBe('hotlineFormat')
    expect(validateOfficeEdit({ ...base, contact_info: 'c'.repeat(501) })).toBe('contactInfoLength')
  })

  it('mirror the database checks for contacts', () => {
    const base = { name: 'Hospital', category: 'health' as const, phone: '(043) 000-0102', address: '', sort_order: '10' }
    expect(validateContactEdit(base)).toBeNull()
    expect(validateContactEdit({ ...base, category: '' })).toBe('categoryRequired')
    expect(validateContactEdit({ ...base, phone: '12' })).toBe('phoneFormat')
    expect(validateContactEdit({ ...base, address: 'a'.repeat(301) })).toBe('addressLength')
    expect(validateContactEdit({ ...base, sort_order: '1000' })).toBe('orderRange')
    expect(validateContactEdit({ ...base, sort_order: '2.5' })).toBe('orderRange')
  })
})
