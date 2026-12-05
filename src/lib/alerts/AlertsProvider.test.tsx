import { act, render, screen } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AlertsPage } from '../../app/alerts/AlertsPage'
import { AlertsProvider } from './AlertsProvider'
import type { Alert } from './types'

const advisory: Alert = {
  id: 'a1',
  title_en: 'Heavy rainfall advisory',
  body_en: 'Avoid low-lying roads.',
  title_fil: 'Paalala: malakas na ulan',
  body_fil: 'Iwasan ang mabababang daan.',
  level: 'advisory',
  scope: 'municipality',
  target_barangay_ids: [],
  starts_at: '2026-11-27T01:00:00Z',
  expires_at: null,
}
const emergency: Alert = {
  id: 'a2',
  title_en: 'Evacuate the creek area',
  body_en: 'Proceed to the barangay hall.',
  title_fil: null,
  body_fil: null,
  level: 'emergency',
  scope: 'barangay',
  target_barangay_ids: [6],
  starts_at: '2026-11-27T02:00:00Z',
  expires_at: null,
}

/** Fake Supabase client: a queue of select() results and a capturable Realtime channel. */
function fakeClient(results: Alert[][]) {
  let onChange: (() => void) | null = null
  let onStatus: ((status: string) => void) | null = null
  const select = vi.fn(async () => ({ data: results.shift() ?? [], error: null }))
  const channel = {
    on: vi.fn((_type: string, _filter: unknown, cb: () => void) => {
      onChange = cb
      return channel
    }),
    subscribe: vi.fn((cb: (status: string) => void) => {
      onStatus = cb
      return channel
    }),
  }
  const client = {
    from: vi.fn(() => ({ select })),
    // The user lives in barangay 6.
    rpc: vi.fn(async () => ({ data: [6], error: null })),
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => 'ok'),
  } as unknown as SupabaseClient
  return {
    client,
    channel,
    select,
    emitChange: () => onChange?.(),
    emitStatus: (s: string) => onStatus?.(s),
  }
}

describe('AlertsProvider (Realtime)', () => {
  it('subscribes to alert changes and reloads the feed when one arrives', async () => {
    const fake = fakeClient([[advisory], [advisory, emergency]])
    render(
      <MemoryRouter>
        <AlertsProvider client={fake.client}>
          <AlertsPage />
        </AlertsProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Heavy rainfall advisory' })).toBeInTheDocument()
    expect(fake.channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'alerts' },
      expect.any(Function),
    )

    act(() => fake.emitStatus('SUBSCRIBED'))
    expect(screen.getByText('Live')).toBeInTheDocument()

    // An admin publishes an emergency alert.
    await act(async () => fake.emitChange())
    const headings = await screen.findAllByRole('heading', { level: 2 })
    expect(headings.map((h) => h.textContent)).toEqual(['Evacuate the creek area', 'Heavy rainfall advisory'])
    expect(fake.select).toHaveBeenCalledTimes(2)
  })

  it('removes the Realtime channel when unmounted', async () => {
    const fake = fakeClient([[]])
    const { unmount } = render(
      <AlertsProvider client={fake.client}>
        <span>child</span>
      </AlertsProvider>,
    )
    await screen.findByText('child')
    unmount()
    expect(fake.client.removeChannel).toHaveBeenCalledWith(fake.channel)
  })

  it('shows Filipino text when available, English otherwise, and other barangays under "All of Cuenca"', async () => {
    const { default: i18n } = await import('../../i18n')
    await i18n.changeLanguage('fil')
    const otherBarangay: Alert = { ...emergency, id: 'a3', title_en: 'Road closed in Ibabao', target_barangay_ids: [9] }
    const fake = fakeClient([[advisory, emergency, otherBarangay]])
    render(
      <MemoryRouter>
        <AlertsProvider client={fake.client}>
          <AlertsPage />
        </AlertsProvider>
      </MemoryRouter>,
    )

    // Filipino where the admin wrote it, English as the fallback (marked lang="en").
    expect(await screen.findByRole('heading', { name: 'Paalala: malakas na ulan' })).toHaveAttribute('lang', 'fil')
    expect(screen.getByRole('heading', { name: 'Evacuate the creek area' })).toHaveAttribute('lang', 'en')
    // "My Barangays" (default) hides the Ibabao alert; "All of Cuenca" lists it after the user's own.
    expect(screen.queryByRole('heading', { name: 'Road closed in Ibabao' })).not.toBeInTheDocument()
    await act(async () => screen.getByRole('button', { name: 'Buong Cuenca' }).click())
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings.at(-1)).toBe('Road closed in Ibabao')
    expect(screen.getByText(/Para sa ibang barangay/)).toBeInTheDocument()
  })
})
