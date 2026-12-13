import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as critical from '../lib/admin/critical'
import * as push from '../pwa/push'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../components/admin/ReportsMap', () => ({ ReportsMap: () => <div /> }))
vi.mock('../components/map/BaseMap', () => ({ BaseMap: () => <div /> }))
vi.mock('../lib/admin/api', () => ({
  fetchAdminReports: vi.fn(async () => []),
  fetchOpenCriticalReports: vi.fn(async () => []),
  subscribeToReports: vi.fn(() => () => {}),
  fetchAdminReport: vi.fn(() => new Promise(() => {})),
  fetchPossibleDuplicates: vi.fn(async () => []),
  fetchActiveOffices: vi.fn(async () => []),
  fetchAllAlerts: vi.fn(async () => []),
  checkAlertText: vi.fn(async () => []),
  fetchKeywords: vi.fn(async () => []),
  previewTriage: vi.fn(),
  fetchAuditEntries: vi.fn(async () => []),
  fetchThresholds: vi.fn(async () => ({ min_confirms: 3, min_disputes: 3, dominance_ratio: 2, updated_at: 't1' })),
}))
vi.mock('../lib/admin/critical', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/admin/critical')>()
  return {
    ...actual,
    fetchUnseenCritical: vi.fn(),
    acknowledgeCritical: vi.fn(async () => {}),
    subscribeToCriticalChanges: vi.fn(() => () => {}),
  }
})
vi.mock('../pwa/push', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pwa/push')>()
  return {
    ...actual,
    pushSupport: vi.fn(() => 'supported'),
    currentSubscription: vi.fn(async () => null),
    enablePush: vi.fn(async () => 'enabled'),
    disablePush: vi.fn(async () => {}),
  }
})

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const FIRE: critical.UnseenCritical = { id: 'k1', main_category: 'fire', barangay_name: 'Dita', created_at: minutesAgo(2) }
const FLOOD: critical.UnseenCritical = {
  id: 'k2',
  main_category: 'flood',
  barangay_name: 'Barangay 1 (Poblacion)',
  created_at: minutesAgo(30),
}

/** A Web Audio stand-in that counts the beeps it is asked to play. */
class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: AudioContextState = 'suspended'
  currentTime = 0
  destination = {}
  beeps = 0
  constructor() {
    FakeAudioContext.instances.push(this)
  }
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  createOscillator() {
    this.beeps += 1
    return { type: 'sine', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
  }
  createGain() {
    return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
  }
}

const unseen = vi.mocked(critical.fetchUnseenCritical)
const acknowledge = vi.mocked(critical.acknowledgeCritical)

beforeEach(() => {
  localStorage.clear()
  document.title = 'CuencaConnect'
  FakeAudioContext.instances = []
  vi.stubGlobal('AudioContext', FakeAudioContext)
  unseen.mockResolvedValue([FIRE])
  acknowledge.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const banner = () => screen.findByRole('alert', { name: /critical report/i })

describe('critical report banner', () => {
  it.each(['/admin/alerts', '/admin/keywords', '/admin/polls'])('shows on %s with the category, barangay, and time', async (path) => {
    renderWithAuth(path, authAs('admin'))
    const alert = await banner()
    expect(within(alert).getByRole('heading', { name: 'Critical Report' })).toBeInTheDocument()
    expect(within(alert).getByText('Fire, Barangay Dita')).toBeInTheDocument()
    expect(within(alert).getByText('2 min ago')).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Open Report' })).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Mark as Seen' })).toBeInTheDocument()
  })

  it('does not repeat "Barangay" and counts several reports', async () => {
    unseen.mockResolvedValue([FIRE, FLOOD])
    renderWithAuth('/admin/alerts', authAs('admin'))
    const alert = await banner()
    expect(within(alert).getByRole('heading', { name: '2 Critical Reports' })).toBeInTheDocument()
    expect(within(alert).getByText('Flood or Landslide, Barangay 1 (Poblacion)')).toBeInTheDocument()
  })

  it('appears when a Realtime change brings a new critical report', async () => {
    let onChange = () => {}
    vi.mocked(critical.subscribeToCriticalChanges).mockImplementation((callback) => {
      onChange = callback
      return () => {}
    })
    unseen.mockResolvedValueOnce([])
    renderWithAuth('/admin/alerts', authAs('admin'))
    await waitFor(() => expect(unseen).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert', { name: /critical report/i })).not.toBeInTheDocument()
    unseen.mockResolvedValueOnce([FIRE])
    onChange()
    expect(await banner()).toBeInTheDocument()
  })

  it('clears on Mark as Seen and stays cleared', async () => {
    renderWithAuth('/admin/keywords', authAs('admin'))
    const alert = await banner()
    await userEvent.click(within(alert).getByRole('button', { name: 'Mark as Seen' }))
    expect(acknowledge).toHaveBeenCalledWith('k1')
    expect(screen.queryByRole('alert', { name: /critical report/i })).not.toBeInTheDocument()
  })

  it('opens the report in the Command Center and counts it as seen', async () => {
    const { router } = renderWithAuth('/admin/alerts', authAs('admin'))
    const alert = await banner()
    await userEvent.click(within(alert).getByRole('button', { name: 'Open Report' }))
    expect(router.state.location.pathname).toBe('/admin/command/k1')
    expect(acknowledge).toHaveBeenCalledTimes(1)
    expect(acknowledge).toHaveBeenCalledWith('k1')
    expect(screen.queryByRole('alert', { name: /critical report/i })).not.toBeInTheDocument()
  })

  it('counts a report as seen when its page is opened directly', async () => {
    unseen.mockResolvedValue([FIRE, FLOOD])
    renderWithAuth('/admin/command/k2', authAs('admin'))
    await waitFor(() => expect(acknowledge).toHaveBeenCalledWith('k2'))
    const alert = await banner()
    expect(within(alert).getByRole('heading', { name: 'Critical Report' })).toBeInTheDocument()
    expect(within(alert).queryByText(/Flood/)).not.toBeInTheDocument()
  })

  it('shows the report again when marking it as seen fails', async () => {
    acknowledge.mockRejectedValueOnce(new Error('offline'))
    renderWithAuth('/admin/alerts', authAs('admin'))
    await userEvent.click(within(await banner()).getByRole('button', { name: 'Mark as Seen' }))
    const alert = await banner()
    expect(within(alert).getByText('Could not mark the report as seen. Try again.')).toBeInTheDocument()
  })

  it('lists three reports and links to the Command Center for the rest', async () => {
    unseen.mockResolvedValue([FIRE, FLOOD, { ...FIRE, id: 'k3' }, { ...FLOOD, id: 'k4' }])
    renderWithAuth('/admin/alerts', authAs('admin'))
    const alert = await banner()
    expect(within(alert).getAllByRole('listitem')).toHaveLength(3)
    expect(within(alert).getByText('1 more critical report is not shown here.')).toBeInTheDocument()
    expect(within(alert).getByRole('link', { name: 'View All in the Command Center' })).toHaveAttribute('href', '/admin/command')
  })

  it('is not shown when there is nothing to see', async () => {
    unseen.mockResolvedValue([])
    renderWithAuth('/admin/alerts', authAs('admin'))
    await waitFor(() => expect(unseen).toHaveBeenCalled())
    expect(screen.queryByRole('alert', { name: /critical report/i })).not.toBeInTheDocument()
  })
})

describe('critical report tab title', () => {
  it('shows the count and restores the title once everything is seen', async () => {
    unseen.mockResolvedValue([FIRE, FLOOD])
    renderWithAuth('/admin/alerts', authAs('admin'))
    await waitFor(() => expect(document.title).toBe('(2) Critical Report - CuencaConnect'))
    const alert = await banner()
    await userEvent.click(within(alert).getAllByRole('button', { name: 'Mark as Seen' })[0])
    await waitFor(() => expect(document.title).toBe('(1) Critical Report - CuencaConnect'))
    await userEvent.click(screen.getByRole('button', { name: 'Mark as Seen' }))
    await waitFor(() => expect(document.title).toBe('CuencaConnect'))
  })
})

describe('critical report sound', () => {
  it('plays the tone after Enable Sound and stops when muted (remembered)', async () => {
    renderWithAuth('/admin/alerts', authAs('admin'))
    await banner()
    await userEvent.click(screen.getByRole('button', { name: 'Enable Sound' }))
    await waitFor(() => expect(FakeAudioContext.instances[0]?.beeps).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: 'Enable Sound' })).not.toBeInTheDocument()

    const mute = screen.getByRole('button', { name: 'Mute Sound' })
    expect(mute).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(mute)
    expect(mute).toHaveAttribute('aria-pressed', 'true')
    expect(localStorage.getItem(critical.SOUND_STORAGE_KEY)).toBe('off')
  })

  it('remembers mute and keeps the banner without sound', async () => {
    localStorage.setItem(critical.SOUND_STORAGE_KEY, 'off')
    renderWithAuth('/admin/alerts', authAs('admin'))
    expect(await banner()).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mute Sound' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Enable Sound' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mark as Seen' }))
    expect(FakeAudioContext.instances.every((ctx) => ctx.beeps === 0)).toBe(true)
  })

  it('hides the sound controls when Web Audio is missing', async () => {
    vi.stubGlobal('AudioContext', undefined)
    renderWithAuth('/admin/alerts', authAs('admin'))
    expect(await banner()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Enable Sound' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mute Sound' })).not.toBeInTheDocument()
  })
})

describe('admin notifications', () => {
  it('turns on Web Push from the admin header (save_push_subscription)', async () => {
    unseen.mockResolvedValue([])
    renderWithAuth('/admin/audit', authAs('admin'))
    await userEvent.click(await screen.findByRole('button', { name: 'Turn On Notifications' }))
    expect(push.enablePush).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('button', { name: 'Turn Off Notifications' })).toBeInTheDocument()
  })

  it('explains when notifications are blocked', async () => {
    unseen.mockResolvedValue([])
    vi.mocked(push.enablePush).mockResolvedValueOnce('denied')
    renderWithAuth('/admin/audit', authAs('admin'))
    await userEvent.click(await screen.findByRole('button', { name: 'Turn On Notifications' }))
    expect(await screen.findByText(/Notifications are blocked in this browser/)).toBeInTheDocument()
  })
})
