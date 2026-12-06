import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as authApi from '../../lib/auth/api'
import { authAs, makeProfile, renderWithAuth } from '../../test/renderWithAuth'

vi.mock('../../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/auth/api')>()
  return { ...actual, updateNotifyReportUpdates: vi.fn(async () => {}) }
})

afterEach(() => vi.clearAllMocks())

describe('Report Updates switch (Profile)', () => {
  it('is on by default, under Notifications', async () => {
    renderWithAuth('/app/profile', authAs('resident'))
    const card = await screen.findByRole('region', { name: 'Notifications' })
    const toggle = within(card).getByRole('switch', { name: 'Report Updates' })
    expect(toggle).toBeChecked()
    expect(toggle).toHaveAccessibleDescription(/always appear in the app/)
  })

  it('saves the change for the signed-in user', async () => {
    const auth = authAs('resident', { profile: makeProfile('resident', { notify_report_updates: false }) })
    renderWithAuth('/app/profile', auth)
    const toggle = await screen.findByRole('switch', { name: 'Report Updates' })
    expect(toggle).not.toBeChecked()
    await userEvent.click(toggle)
    expect(authApi.updateNotifyReportUpdates).toHaveBeenCalledWith('user-resident', true)
    expect(auth.refreshProfile).toHaveBeenCalled()
    expect(toggle).toBeChecked()
  })

  it('keeps the old value and explains when saving fails', async () => {
    vi.mocked(authApi.updateNotifyReportUpdates).mockRejectedValueOnce(new Error('offline'))
    renderWithAuth('/app/profile', authAs('resident'))
    const toggle = await screen.findByRole('switch', { name: 'Report Updates' })
    await userEvent.click(toggle)
    expect(await screen.findByText(/The setting could not be saved/)).toBeInTheDocument()
    expect(toggle).toBeChecked()
  })
})
