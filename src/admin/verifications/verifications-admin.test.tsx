import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../lib/verification/api'
import * as adminApi from '../../lib/verification/adminApi'
import { authAs, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../components/admin/ReportsMap', () => ({ ReportsMap: () => null }))
vi.mock('../../lib/verification/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/verification/api')>()
  return { ...actual, fetchIdTypes: vi.fn() }
})
vi.mock('../../lib/verification/adminApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/verification/adminApi')>()
  return {
    ...actual,
    fetchPendingVerifications: vi.fn(),
    fetchVerificationDetail: vi.fn(),
    fetchPendingVerificationCount: vi.fn(),
    fetchPurgeOverdue: vi.fn(),
    reviewVerification: vi.fn(),
    fetchIdImageUrl: vi.fn(),
    createIdType: vi.fn(),
    updateIdType: vi.fn(),
  }
})

const PENDING: adminApi.PendingVerification[] = [
  { id: 'v-old', display_name: 'Ana Reyes', barangay_name: 'Dita', id_type_name: 'Passport', has_back: false, submitted_at: '2026-12-09T01:00:00Z' },
  { id: 'v-new', display_name: 'Ben Cruz', barangay_name: 'Poblacion 1', id_type_name: 'UMID', has_back: true, submitted_at: '2026-12-11T01:00:00Z' },
]

const DETAIL: adminApi.VerificationDetail = {
  id: 'v-new',
  display_name: 'Ben Cruz',
  barangay_name: 'Poblacion 1',
  id_type_name: 'UMID',
  status: 'pending',
  has_back: true,
  rejection_reason: null,
  submitted_at: '2026-12-11T01:00:00Z',
  reviewed_at: null,
  reviewer_name: null,
  images_purged_at: null,
}

beforeEach(() => {
  vi.mocked(adminApi.fetchPendingVerifications).mockReset().mockResolvedValue(PENDING)
  vi.mocked(adminApi.fetchVerificationDetail).mockReset().mockResolvedValue(DETAIL)
  vi.mocked(adminApi.fetchPendingVerificationCount).mockReset().mockResolvedValue(2)
  vi.mocked(adminApi.fetchPurgeOverdue).mockReset().mockResolvedValue(0)
  vi.mocked(adminApi.reviewVerification).mockReset().mockResolvedValue(undefined)
  vi.mocked(adminApi.fetchIdImageUrl).mockReset().mockResolvedValue({ url: 'https://example.test/signed-1', expiresIn: 60 })
  vi.mocked(adminApi.createIdType).mockReset().mockResolvedValue(undefined)
  vi.mocked(adminApi.updateIdType).mockReset().mockResolvedValue(undefined)
  vi.mocked(api.fetchIdTypes).mockReset().mockResolvedValue([
    { id: 1, name: 'PhilSys National ID', is_active: true, sort_order: 10 },
    { id: 8, name: 'Student ID', is_active: false, sort_order: 80 },
  ])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('admin sidebar: Verifications', () => {
  it('shows the number of pending verifications and highlights the page', async () => {
    renderWithAuth('/admin/verifications', authAs('admin'))
    const nav = await screen.findByRole('navigation', { name: 'Admin navigation' })
    const link = within(nav).getByRole('link', { name: /Verifications/ })
    expect(link).toHaveAttribute('href', '/admin/verifications')
    expect(link).toHaveAttribute('aria-current', 'page')
    expect(await within(link).findByLabelText('2 pending verifications')).toHaveTextContent('2')
  })

  it('hides the badge when nothing is pending', async () => {
    vi.mocked(adminApi.fetchPendingVerificationCount).mockResolvedValue(0)
    renderWithAuth('/admin/command', authAs('admin'))
    const nav = await screen.findByRole('navigation', { name: 'Admin navigation' })
    await waitFor(() => expect(adminApi.fetchPendingVerificationCount).toHaveBeenCalled())
    expect(within(nav).queryByLabelText(/pending verifications/)).not.toBeInTheDocument()
  })
})

describe('/admin/verifications', () => {
  it('lists pending verifications oldest first, without images', async () => {
    renderWithAuth('/admin/verifications', authAs('admin'))
    const table = await screen.findByRole('table', { name: 'Pending ID verifications' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getAllByRole('cell')[0].textContent)).toEqual(['Ana Reyes', 'Ben Cruz'])
    expect(within(rows[1]).getByText('Poblacion 1')).toBeInTheDocument()
    expect(within(rows[1]).getByRole('link', { name: 'Review the ID of Ben Cruz' })).toHaveAttribute('href', '/admin/verifications/v-new')
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Manage ID Types' })).toHaveAttribute('href', '/admin/verifications/id-types')
  })

  it('says when nothing is waiting', async () => {
    vi.mocked(adminApi.fetchPendingVerifications).mockResolvedValue([])
    renderWithAuth('/admin/verifications', authAs('admin'))
    expect(await screen.findByText('No ID verifications are waiting for review.')).toBeInTheDocument()
  })

  it('warns when the image purge is overdue', async () => {
    vi.mocked(adminApi.fetchPurgeOverdue).mockResolvedValue(3)
    renderWithAuth('/admin/verifications', authAs('admin'))
    expect(await screen.findByText(/The images of 3 reviewed verifications are more than a day past/)).toBeInTheDocument()
  })
})

describe('/admin/verifications/:id', () => {
  it('shows the resident, barangay, and ID type; images load only on request', async () => {
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    expect(await screen.findByRole('heading', { name: 'ID of Ben Cruz' })).toBeInTheDocument()
    expect(screen.getByText('Poblacion 1')).toBeInTheDocument()
    expect(screen.getByText('UMID')).toBeInTheDocument()
    expect(adminApi.fetchIdImageUrl).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Load the front image' }))
    const img = await screen.findByRole('img', { name: 'Front of the ID of Ben Cruz' })
    expect(img).toHaveAttribute('src', 'https://example.test/signed-1')
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(adminApi.fetchIdImageUrl).toHaveBeenCalledWith('v-new', 'front')
    // The back side is available too, because has_back is true.
    expect(screen.getByRole('button', { name: 'Load the back image' })).toBeInTheDocument()
  })

  it('drops an expired link and reloads it on demand (a new audited view)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Load the front image' }))
    await screen.findByRole('img', { name: 'Front of the ID of Ben Cruz' })
    await act(async () => {
      vi.advanceTimersByTime(56_000)
    })
    expect(screen.queryByRole('img', { name: 'Front of the ID of Ben Cruz' })).not.toBeInTheDocument()
    expect(screen.getByText('The image link expired. Reload the image to view it again.')).toBeInTheDocument()
    vi.mocked(adminApi.fetchIdImageUrl).mockResolvedValue({ url: 'https://example.test/signed-2', expiresIn: 60 })
    await user.click(screen.getByRole('button', { name: 'Reload the front image' }))
    expect(await screen.findByRole('img', { name: 'Front of the ID of Ben Cruz' })).toHaveAttribute('src', 'https://example.test/signed-2')
    expect(adminApi.fetchIdImageUrl).toHaveBeenCalledTimes(2)
  })

  it('shows "Image deleted after review" for purged images', async () => {
    vi.mocked(adminApi.fetchVerificationDetail).mockResolvedValue({
      ...DETAIL,
      status: 'approved',
      reviewed_at: '2026-11-01T01:00:00Z',
      reviewer_name: 'Admin One',
      images_purged_at: '2026-11-08T18:17:00Z',
    })
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    expect(await screen.findAllByText('Image deleted after review')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /Load the/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.getByText('This verification was already reviewed and cannot be changed.')).toBeInTheDocument()
  })

  it('shows the Edge Function refusal for a purged image', async () => {
    const user = userEvent.setup()
    vi.mocked(adminApi.fetchIdImageUrl).mockRejectedValue(new adminApi.IdImageError('image_deleted', 'Image deleted after review'))
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Load the front image' }))
    expect(await screen.findByText('Image deleted after review')).toBeInTheDocument()
  })

  it('approves and returns to the list', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(adminApi.reviewVerification).toHaveBeenCalledWith('v-new', 'approve', null)
    expect(await screen.findByText('The ID of Ben Cruz was approved.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'ID Verifications' })).toBeInTheDocument()
  })

  it('rejecting requires a reason', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Reject' }))
    await user.click(screen.getByRole('button', { name: 'Reject With This Reason' }))
    expect(screen.getByText('Write a reason before rejecting.')).toBeInTheDocument()
    expect(adminApi.reviewVerification).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('Reason (shown to the resident)'), '  The photo is blurred.  ')
    await user.click(screen.getByRole('button', { name: 'Reject With This Reason' }))
    expect(adminApi.reviewVerification).toHaveBeenCalledWith('v-new', 'reject', 'The photo is blurred.')
    expect(await screen.findByText(/The ID of Ben Cruz was not approved/)).toBeInTheDocument()
  })

  it('shows a database refusal in the admin’s language', async () => {
    const user = userEvent.setup()
    vi.mocked(adminApi.reviewVerification).mockRejectedValue(new Error('This verification was already reviewed.'))
    renderWithAuth('/admin/verifications/v-new', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This verification was already reviewed.')
  })
})

describe('/admin/verifications/id-types', () => {
  it('lists active and inactive types and adds a new one', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/verifications/id-types', authAs('admin'))
    expect(await screen.findByRole('heading', { name: 'Accepted ID Types' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Activate Student ID' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Deactivate PhilSys National ID' })).toBeInTheDocument()

    const add = screen.getByRole('form', { name: 'Add an ID Type' })
    await user.click(within(add).getByRole('button', { name: 'Add' }))
    expect(within(add).getByRole('alert')).toHaveTextContent('Enter a name.')
    await user.type(within(add).getByLabelText('Name'), 'PRC ID')
    await user.click(within(add).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(adminApi.createIdType).toHaveBeenCalledWith({ name: 'PRC ID', sort_order: 90 }))
  })

  it('deactivates a type instead of deleting it', async () => {
    const user = userEvent.setup()
    renderWithAuth('/admin/verifications/id-types', authAs('admin'))
    await user.click(await screen.findByRole('button', { name: 'Deactivate PhilSys National ID' }))
    expect(adminApi.updateIdType).toHaveBeenCalledWith(1, { is_active: false })
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  })

  it('validates the name like the database', () => {
    expect(adminApi.validateIdTypeName(' ')).toBe('nameRequired')
    expect(adminApi.validateIdTypeName('A')).toBe('nameLength')
    expect(adminApi.validateIdTypeName('x'.repeat(81))).toBe('nameLength')
    expect(adminApi.validateIdTypeName('Barangay ID')).toBeNull()
  })
})
