import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { refreshTiming, resetTimingForTests } from '../../lib/timing/logger'
import { readTestSettings } from '../../lib/timing/settings'
import { TimingSettingsPanel } from './TimingSettingsPanel'

const transport = (enabled: boolean) => ({
  readEnabled: async () => enabled,
  serverNow: async () => Date.now(),
  log: async () => {},
})

describe('Test Settings panel', () => {
  afterEach(() => {
    localStorage.clear()
    resetTimingForTests()
  })

  it('is hidden while the timing log is off', async () => {
    resetTimingForTests(transport(false))
    await refreshTiming()
    const { container } = render(<TimingSettingsPanel />)
    expect(container).toBeEmptyDOMElement()
  })

  it('appears when the log is turned on and remembers the label and network', async () => {
    resetTimingForTests(transport(true))
    render(<TimingSettingsPanel />)
    expect(screen.queryByRole('heading', { name: 'Test Settings' })).not.toBeInTheDocument()
    await act(() => refreshTiming())
    expect(screen.getByRole('heading', { name: 'Test Settings' })).toBeInTheDocument()
    expect(screen.getByText('Choose the network before starting the trials.')).toBeInTheDocument()

    const user = userEvent.setup()
    await user.type(screen.getByRole('textbox', { name: 'Device label' }), 'Phone A')
    await user.click(screen.getByRole('radio', { name: 'Cellular Data' }))
    expect(readTestSettings()).toEqual({ deviceLabel: 'Phone A', network: 'cellular' })
    expect(screen.getByRole('radio', { name: 'Cellular Data' })).toBeChecked()
    expect(screen.queryByText('Choose the network before starting the trials.')).not.toBeInTheDocument()
  })
})
