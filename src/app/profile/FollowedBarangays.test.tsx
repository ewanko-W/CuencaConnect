import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as follow from '../../lib/alerts/follow'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/alerts/follow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/alerts/follow')>()
  return {
    ...actual,
    fetchFollowedBarangays: vi.fn(async () => [1]),
    followBarangay: vi.fn(async () => {}),
    unfollowBarangay: vi.fn(async () => {}),
  }
})
vi.mock('../../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/auth/api')>()
  return {
    ...actual,
    fetchBarangays: vi.fn(async () => [
      { id: 1, name: 'Balagbag' },
      { id: 6, name: 'Dita' },
      { id: 9, name: 'Ibabao' },
    ]),
  }
})

afterEach(() => vi.clearAllMocks())

describe('Followed barangays (profile)', () => {
  it('lists followed barangays, follows another, and never offers the own barangay', async () => {
    const user = userEvent.setup()
    // An unverified resident of Dita (barangay 6) can follow barangays too.
    renderWithAuth('/app/profile', authAs('resident', { profile: makeProfile('resident', { barangay_id: 6 }) }))

    const section = await screen.findByRole('region', { name: 'Barangays You Follow' })
    expect(await within(section).findByText('Your barangay: Dita (always included)')).toBeInTheDocument()
    const list = within(section).getByRole('list', { name: 'Followed barangays' })
    expect(list).toHaveTextContent('Balagbag')

    const select = within(section).getByRole('combobox', { name: 'Add a barangay' })
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a barangay', 'Ibabao'])
    await user.selectOptions(select, '9')
    await user.click(within(section).getByRole('button', { name: 'Follow' }))
    expect(follow.followBarangay).toHaveBeenCalledWith(9)

    await user.click(within(section).getByRole('button', { name: 'Stop following Balagbag' }))
    await waitFor(() => expect(follow.unfollowBarangay).toHaveBeenCalledWith(1))
  })

  it('stops offering more barangays at the limit of 5', async () => {
    vi.mocked(follow.fetchFollowedBarangays).mockResolvedValueOnce([1, 2, 3, 4, 5])
    renderWithAuth('/app/profile', authAs('resident', { profile: makeProfile('resident', { barangay_id: 6 }) }))
    const section = await screen.findByRole('region', { name: 'Barangays You Follow' })
    expect(await within(section).findByText(/You follow 5 barangays, the maximum/)).toBeInTheDocument()
    expect(within(section).queryByRole('combobox')).not.toBeInTheDocument()
  })
})
