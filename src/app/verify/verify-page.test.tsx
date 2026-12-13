import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'
import * as api from '../../lib/verification/api'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/verification/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/verification/api')>()
  return {
    ...actual,
    fetchIdTypes: vi.fn(),
    fetchMyVerification: vi.fn(),
    prepareIdPhoto: vi.fn(),
    submitVerification: vi.fn(),
    fetchUnreadVerificationNotifications: vi.fn(async () => []),
    markVerificationNotificationsRead: vi.fn(async () => {}),
  }
})

const TYPES = [
  { id: 1, name: 'PhilSys National ID', is_active: true, sort_order: 10 },
  { id: 2, name: "Driver's License", is_active: true, sort_order: 20 },
]

function resident(status: 'unverified' | 'pending' | 'approved' | 'rejected') {
  return authAs('resident', { profile: makeProfile('resident', { verification_status: status }) })
}

const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' })

beforeEach(() => {
  vi.mocked(api.fetchIdTypes).mockReset().mockResolvedValue(TYPES)
  vi.mocked(api.fetchMyVerification).mockReset().mockResolvedValue(null)
  vi.mocked(api.prepareIdPhoto).mockReset().mockImplementation(async (file) => new Blob([file], { type: 'image/jpeg' }))
  vi.mocked(api.submitVerification).mockReset().mockResolvedValue('v-1')
  vi.mocked(api.markVerificationNotificationsRead).mockClear()
  vi.mocked(api.fetchUnreadVerificationNotifications).mockReset().mockResolvedValue([])
  URL.createObjectURL = vi.fn(() => 'blob:preview')
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
})

describe('/app/verify (resident ID verification)', () => {
  it('unverified: shows the form and what is stored', async () => {
    renderWithAuth('/app/verify', resident('unverified'))
    expect(await screen.findByRole('heading', { name: 'Your Account Is Not Verified Yet' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Submit Your ID' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'What We Store' })).toBeInTheDocument()
    expect(screen.getByText('We never record your ID number.')).toBeInTheDocument()
    expect(screen.getByText('The photos are deleted 7 days after the review.')).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: 'PhilSys National ID' })).toBeInTheDocument()
    // No field for the ID number anywhere on the page.
    expect(screen.queryByLabelText(/number/i)).not.toBeInTheDocument()
  })

  it('requires an ID type and the front photo', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/verify', resident('unverified'))
    await user.click(await screen.findByRole('button', { name: 'Submit for Review' }))
    expect(screen.getByText('Choose the type of your ID.')).toBeInTheDocument()
    expect(screen.getByText('Add a photo of the front of your ID.')).toBeInTheDocument()
    expect(api.submitVerification).not.toHaveBeenCalled()
  })

  it('prepares the photos on the device, then submits them with the ID type', async () => {
    const user = userEvent.setup()
    const auth = resident('unverified')
    renderWithAuth('/app/verify', auth)
    await user.selectOptions(await screen.findByLabelText('ID type'), "Driver's License")
    await user.upload(screen.getByLabelText('Upload a photo of the front of your ID'), photo('front.jpg'))
    expect(await screen.findByRole('img', { name: 'Photo of the front of your ID' })).toBeInTheDocument()
    await user.upload(screen.getByLabelText('Take a photo of the back of your ID'), photo('back.jpg'))
    expect(await screen.findByRole('img', { name: 'Photo of the back of your ID' })).toBeInTheDocument()
    expect(api.prepareIdPhoto).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: 'Submit for Review' }))
    await waitFor(() => expect(api.submitVerification).toHaveBeenCalledTimes(1))
    const input = vi.mocked(api.submitVerification).mock.calls[0][0]
    expect(input.userId).toBe('user-resident')
    expect(input.idTypeId).toBe(2)
    expect(input.front).toBeInstanceOf(Blob)
    expect(input.back).toBeInstanceOf(Blob)
    expect(await screen.findByText('Your ID was sent. You will be notified when it has been reviewed.')).toBeInTheDocument()
    expect(auth.refreshProfile).toHaveBeenCalled()
  })

  it('the back photo is optional and can be removed', async () => {
    const user = userEvent.setup()
    renderWithAuth('/app/verify', resident('unverified'))
    await user.selectOptions(await screen.findByLabelText('ID type'), 'PhilSys National ID')
    await user.upload(screen.getByLabelText('Upload a photo of the front of your ID'), photo('front.jpg'))
    await user.upload(screen.getByLabelText('Upload a photo of the back of your ID'), photo('back.jpg'))
    await user.click(await screen.findByRole('button', { name: 'Remove the photo of the back of your ID' }))
    expect(screen.queryByRole('img', { name: 'Photo of the back of your ID' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Submit for Review' }))
    await waitFor(() => expect(api.submitVerification).toHaveBeenCalled())
    expect(vi.mocked(api.submitVerification).mock.calls[0][0].back).toBeNull()
  })

  it('shows a photo problem found on the device', async () => {
    const user = userEvent.setup()
    vi.mocked(api.prepareIdPhoto).mockRejectedValue(new Error('Photos must be JPEG, PNG, or WebP.'))
    renderWithAuth('/app/verify', resident('unverified'))
    await user.upload(await screen.findByLabelText('Upload a photo of the front of your ID'), photo('front.jpg'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Photos must be JPEG, PNG, or WebP.')
  })

  it('shows database refusals in the user’s language', async () => {
    const user = userEvent.setup()
    vi.mocked(api.submitVerification).mockRejectedValue(new Error('Your ID is already being reviewed.'))
    renderWithAuth('/app/verify', resident('unverified'))
    await user.selectOptions(await screen.findByLabelText('ID type'), 'PhilSys National ID')
    await user.upload(screen.getByLabelText('Upload a photo of the front of your ID'), photo('front.jpg'))
    await user.click(await screen.findByRole('button', { name: 'Submit for Review' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your ID is already being reviewed.')
  })

  it('offline: explains that the ID needs a connection and does not upload', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    const user = userEvent.setup()
    renderWithAuth('/app/verify', resident('unverified'))
    expect((await screen.findAllByText(/You are offline. Connect to the internet to submit your ID/)).length).toBeGreaterThan(0)
    await user.selectOptions(await screen.findByLabelText('ID type'), 'PhilSys National ID')
    await user.upload(screen.getByLabelText('Upload a photo of the front of your ID'), photo('front.jpg'))
    await user.click(await screen.findByRole('button', { name: 'Submit for Review' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/You are offline/)
    expect(api.submitVerification).not.toHaveBeenCalled()
  })

  it('pending: "We are reviewing your ID", without a form', async () => {
    vi.mocked(api.fetchMyVerification).mockResolvedValue({
      id: 'v-1',
      status: 'pending',
      id_type_name: 'Passport',
      rejection_reason: null,
      submitted_at: '2026-12-10T02:00:00Z',
      reviewed_at: null,
    })
    renderWithAuth('/app/verify', resident('pending'))
    expect(await screen.findByRole('heading', { name: 'We Are Reviewing Your ID' })).toBeInTheDocument()
    expect(await screen.findByText('Passport')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Submit Your ID' })).not.toBeInTheDocument()
  })

  it('approved: confirms the account is verified', async () => {
    renderWithAuth('/app/verify', resident('approved'))
    expect(await screen.findByRole('heading', { name: 'Your Account Is Verified' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit for Review' })).not.toBeInTheDocument()
  })

  it('rejected: shows the reason and lets the resident submit again', async () => {
    const user = userEvent.setup()
    vi.mocked(api.fetchMyVerification).mockResolvedValue({
      id: 'v-1',
      status: 'rejected',
      id_type_name: 'Postal ID',
      rejection_reason: 'The photo is blurred.',
      submitted_at: '2026-12-10T02:00:00Z',
      reviewed_at: '2026-12-11T02:00:00Z',
    })
    renderWithAuth('/app/verify', resident('rejected'))
    expect(await screen.findByRole('heading', { name: 'Your ID Was Not Approved' })).toBeInTheDocument()
    expect(await screen.findByText('The photo is blurred.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Submit Your ID' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Submit Again' }))
    expect(screen.getByRole('heading', { name: 'Submit Your ID' })).toBeInTheDocument()
  })

  it('opening the page marks the decision notifications as read', async () => {
    renderWithAuth('/app/verify', resident('approved'))
    await screen.findByRole('heading', { name: 'Your Account Is Verified' })
    await waitFor(() => expect(api.markVerificationNotificationsRead).toHaveBeenCalled())
  })

  it('shows the page in Filipino', async () => {
    await i18n.changeLanguage('fil')
    renderWithAuth('/app/verify', resident('unverified'))
    expect(await screen.findByRole('heading', { name: 'Beripikasyon ng ID' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ang Aming Iniimbak' })).toBeInTheDocument()
  })
})

describe('links to /app/verify replace the dead ends', () => {
  it('the verification gate links to the verify page', async () => {
    renderWithAuth('/app/report/emergency', resident('unverified'))
    expect(await screen.findByRole('link', { name: 'Verify My ID' })).toHaveAttribute('href', '/app/verify')
  })

  it('while pending, the gate links to the status', async () => {
    renderWithAuth('/app/map', resident('pending'))
    expect(await screen.findByRole('link', { name: 'View Verification Status' })).toHaveAttribute('href', '/app/verify')
  })

  it('Profile links to the verify page; Home has no account status card', async () => {
    renderWithAuth('/app', resident('rejected'))
    await screen.findByRole('region', { name: 'Send a Report' })
    expect(screen.queryByRole('heading', { name: 'Account Status' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Verify My ID' })).not.toBeInTheDocument()
    renderWithAuth('/app/profile', resident('unverified'))
    expect((await screen.findAllByRole('link', { name: 'Verify My ID' })).length).toBeGreaterThan(0)
  })

  it('the Profile icon and the Profile page mark a new decision until the page is opened', async () => {
    vi.mocked(api.fetchUnreadVerificationNotifications).mockResolvedValue([
      { id: 'n-1', verification_id: 'v-1', event: 'approved', created_at: '2026-12-11T02:00:00Z', read_at: null },
    ])
    renderWithAuth('/app/profile', resident('approved'))
    expect(await screen.findByRole('link', { name: 'Profile (new ID verification update)' })).toHaveAttribute('href', '/app/profile')
    expect(screen.getByText('New')).toHaveClass('badge--new')
  })
})
