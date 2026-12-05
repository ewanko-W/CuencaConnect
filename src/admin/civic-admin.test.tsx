import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as announcements from '../lib/civic/announcements'
import * as services from '../lib/civic/services'
import type { Announcement, ServiceDetail } from '../lib/civic/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, fetchBarangays: vi.fn(async () => [{ id: 6, name: 'Dita' }, { id: 9, name: 'Ibabao' }]) }
})
vi.mock('../lib/admin/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/admin/api')>()
  return { ...actual, checkAlertText: vi.fn(async () => ['phone']) }
})

const PUBLISHED: Announcement = {
  id: 'p1',
  title: 'Water interruption',
  body: 'Store water tonight.',
  category: 'advisory',
  image_path: null,
  event_date: null,
  target_barangay_ids: [6],
  is_pinned: false,
  status: 'published',
  published_at: '2026-12-03T00:00:00Z',
  created_at: '2026-12-03T00:00:00Z',
  updated_at: '2026-12-03T00:00:00Z',
}

vi.mock('../lib/civic/announcements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/announcements')>()
  return {
    ...actual,
    fetchAllAnnouncements: vi.fn(async () => [PUBLISHED, { ...PUBLISHED, id: 'd1', title: 'Draft notice', status: 'draft', target_barangay_ids: [] }]),
    saveAnnouncement: vi.fn(async () => {}),
    updateAnnouncement: vi.fn(async () => {}),
    deleteAnnouncement: vi.fn(async () => {}),
  }
})

const OFFICE = { id: 2, code: 'BFP', name: 'Bureau of Fire Protection - Cuenca', hotline: null, contact_info: null, office_hours: null, contact_numbers: [] }
const SERVICE: ServiceDetail = {
  id: 's1',
  office_id: 2,
  name: 'Fire drill and lecture',
  description: 'A fire drill for a school or office.',
  who_may_avail: null,
  fee_amount: null,
  fee_note: null,
  processing_time: null,
  is_published: false,
  sort_order: 0,
  office: OFFICE,
  requirements: [
    { requirement: 'First requirement', where_to_secure: null },
    { requirement: 'Second requirement', where_to_secure: null },
  ],
  steps: [],
}

vi.mock('../lib/civic/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/services')>()
  return {
    ...actual,
    fetchCharterOffices: vi.fn(async () => [OFFICE]),
    fetchOfficeServices: vi.fn(async () => [SERVICE]),
    saveService: vi.fn(async () => 's1'),
    deleteService: vi.fn(async () => {}),
    updateOfficeContact: vi.fn(async () => {}),
  }
})

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('admin news', () => {
  it('validates the form before saving', async () => {
    renderWithAuth('/admin/announcements', authAs('admin'))
    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The title needs 3 to 150 characters.')
    expect(announcements.saveAnnouncement).not.toHaveBeenCalled()
  })

  it('publishes a post for selected barangays after confirming', async () => {
    renderWithAuth('/admin/announcements', authAs('admin'))
    await userEvent.type(await screen.findByLabelText('Title'), 'Road repair in Dita')
    await userEvent.type(screen.getByLabelText('Text'), 'One lane is closed. Call 0917 123 4567.')
    await userEvent.click(screen.getByRole('radio', { name: 'Selected barangays' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Dita' }))
    expect(await screen.findByText('Possible personal data. Check the text before publishing:')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(window.confirm).toHaveBeenCalledWith('Publish this post for 1 barangay?')
    await waitFor(() =>
      expect(announcements.saveAnnouncement).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Road repair in Dita', allBarangays: false, targetBarangayIds: [6] }),
        'published',
        null,
      ),
    )
    expect(await screen.findByRole('status')).toHaveTextContent('The post was saved.')
  })

  it('pins and archives published posts, and deletes only unpublished ones', async () => {
    renderWithAuth('/admin/announcements', authAs('admin'))
    const published = (await screen.findByRole('heading', { name: 'Water interruption' })).closest('li')!
    expect(within(published).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    await userEvent.click(within(published).getByRole('button', { name: 'Pin' }))
    expect(announcements.updateAnnouncement).toHaveBeenCalledWith('p1', { is_pinned: true })
    await userEvent.click(within(published).getByRole('button', { name: 'Archive' }))
    expect(announcements.updateAnnouncement).toHaveBeenCalledWith('p1', { status: 'archived' })
    const draft = screen.getByRole('heading', { name: 'Draft notice' }).closest('li')!
    await userEvent.click(within(draft).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(announcements.deleteAnnouncement).toHaveBeenCalledWith('d1'))
  })

  it('filters posts by status', async () => {
    renderWithAuth('/admin/announcements', authAs('admin'))
    await screen.findByRole('heading', { name: 'Water interruption' })
    await userEvent.click(within(screen.getByRole('group', { name: 'Filter by status' })).getByRole('button', { name: 'Draft' }))
    expect(screen.queryByRole('heading', { name: 'Water interruption' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Draft notice' })).toBeInTheDocument()
  })
})

describe("admin Citizen's Charter", () => {
  it('edits a service, reorders its requirements, and saves it in one step', async () => {
    renderWithAuth('/admin/services', authAs('admin'))
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Fire drill and lecture' }))
    expect(screen.getByRole('button', { name: 'Move Requirement 1 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Requirement 2 down' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Move Requirement 2 up' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Published (visible to residents)' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save service' }))
    await waitFor(() =>
      expect(services.saveService).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 's1',
          isPublished: true,
          requirements: [
            { requirement: 'Second requirement', whereToSecure: '' },
            { requirement: 'First requirement', whereToSecure: '' },
          ],
        }),
      ),
    )
  })

  it('rejects invalid contact numbers and saves valid ones', async () => {
    renderWithAuth('/admin/services', authAs('admin'))
    const numbers = await screen.findByLabelText('Contact numbers (one per line, up to 5)')
    await userEvent.type(numbers, 'call us')
    await userEvent.click(screen.getByRole('button', { name: 'Save hours and numbers' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/digits, spaces/)
    await userEvent.clear(numbers)
    await userEvent.type(numbers, '(043) 000-0002')
    await userEvent.type(screen.getByLabelText('Office hours'), 'Monday to Friday')
    await userEvent.click(screen.getByRole('button', { name: 'Save hours and numbers' }))
    await waitFor(() => expect(services.updateOfficeContact).toHaveBeenCalledWith(2, 'Monday to Friday', ['(043) 000-0002']))
  })
})
