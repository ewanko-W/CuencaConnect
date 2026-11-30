import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as push from '../../pwa/push'
import { PushSettings } from './PushSettings'

vi.mock('../../pwa/push', () => ({
  pushSupport: vi.fn(() => 'supported'),
  currentSubscription: vi.fn(async () => null),
  enablePush: vi.fn(async () => 'enabled'),
  disablePush: vi.fn(async () => {}),
}))

afterEach(() => vi.clearAllMocks())

describe('PushSettings', () => {
  it('turns notifications on and off', async () => {
    const user = userEvent.setup()
    render(<PushSettings />)
    expect(await screen.findByText('Notifications are off for this device.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Turn on notifications' }))
    expect(push.enablePush).toHaveBeenCalled()
    expect(await screen.findByText('Notifications are on for this device.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Turn off notifications' }))
    expect(push.disablePush).toHaveBeenCalled()
  })

  it('explains a blocked permission', async () => {
    vi.mocked(push.enablePush).mockResolvedValueOnce('denied')
    const user = userEvent.setup()
    render(<PushSettings />)
    await user.click(await screen.findByRole('button', { name: 'Turn on notifications' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/blocked for this site/)
  })

  it('tells iPhone users to add the app to the Home Screen first', () => {
    vi.mocked(push.pushSupport).mockReturnValue('ios-needs-install')
    render(<PushSettings />)
    expect(screen.getByText(/add CuencaConnect to your Home Screen/)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('says when push is not set up on the server', () => {
    vi.mocked(push.pushSupport).mockReturnValue('not-configured')
    render(<PushSettings />)
    expect(screen.getByText(/not set up on this server/)).toBeInTheDocument()
  })
})
