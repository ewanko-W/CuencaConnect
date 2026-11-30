import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as authApi from '../lib/auth/api'
import { authAs, makeProfile, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, acceptCurrentConsent: vi.fn(async () => {}) }
})

afterEach(() => vi.clearAllMocks())

describe('Privacy notice v3 (re-consent)', () => {
  it('asks a resident who accepted an older notice to accept the new one before using the app', async () => {
    const auth = authAs('resident', { profile: makeProfile('resident', { consent_version: '2026-11-v2' }) })
    const user = userEvent.setup()
    renderWithAuth('/app/report', auth)

    expect(await screen.findByRole('heading', { name: 'Updated privacy notice' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Privacy notice (version 2026-12-v3)' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Resident navigation' })).not.toBeInTheDocument()

    const accept = screen.getByRole('button', { name: 'Accept and continue' })
    expect(accept).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /agree to the updated privacy notice/ }))
    await user.click(accept)
    expect(authApi.acceptCurrentConsent).toHaveBeenCalled()
    expect(auth.refreshProfile).toHaveBeenCalled()
  })

  it('does not interrupt residents who already accepted the current notice', async () => {
    renderWithAuth('/app', authAs('resident'))
    expect(await screen.findByRole('navigation', { name: 'Resident navigation' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Updated privacy notice' })).not.toBeInTheDocument()
  })
})
