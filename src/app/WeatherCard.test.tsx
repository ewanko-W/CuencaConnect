import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { CACHE_KEY, CACHE_VERSION, PLACE_KEY, parseForecast } from '../lib/weather/weather'
import { sampleResponse } from '../test/weatherFixture'
import { WeatherCard } from './WeatherCard'

const NOW = new Date('2026-12-05T06:00:00Z') // 2 PM in Manila

function serve(body: unknown = sampleResponse()) {
  const fetchFn = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(body), { status: 200 }),
  )
  vi.stubGlobal('fetch', fetchFn)
  return fetchFn
}

function mockGeolocation(granted = false) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback) =>
        success({ coords: { latitude: 13.876543, longitude: 121.012345, accuracy: 900 } } as GeolocationPosition),
    },
  })
  Object.defineProperty(navigator, 'permissions', {
    configurable: true,
    value: { query: async () => ({ state: granted ? 'granted' : 'prompt' }) },
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'geolocation')
  Reflect.deleteProperty(navigator, 'permissions')
})

describe('WeatherCard', () => {
  it('shows the current weather, today, the next 3 days, and the credits', async () => {
    const fetchFn = serve()
    render(<WeatherCard />)
    const card = await screen.findByRole('region', { name: 'Weather' })
    expect(await within(card).findByText('31°C')).toBeInTheDocument()
    expect(within(card).getByText('Cuenca town centre')).toBeInTheDocument()
    expect(within(card).getByText('Partly cloudy')).toBeInTheDocument()
    expect(within(card).getByText('Feels like 35°C')).toBeInTheDocument()
    const facts = within(card)
      .getAllByRole('term')
      .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`)
    expect(facts).toEqual([
      'Humidity: 74%',
      'Wind: 12 km/h',
      'Chance of rain (today): 40%',
      "Today's high and low: 32°C / 25°C",
    ])
    const days = within(within(card).getByRole('list', { name: '3-day forecast' })).getAllByRole('listitem')
    expect(days).toHaveLength(3)
    expect(days[0]).toHaveTextContent(/Rain/)
    expect(days[0]).toHaveTextContent('High 31°C, low 25°C')
    expect(within(card).getByText(/^Last updated:/)).toBeInTheDocument()
    expect(within(card).queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View PAGASA advisories/ })).toHaveAttribute('href', 'https://www.pagasa.dost.gov.ph')
    expect(screen.getByRole('link', { name: 'Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/')
    expect(screen.getByText(/Weather data by/)).toBeInTheDocument()
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(String(fetchFn.mock.calls[0][0])).toContain('latitude=13.91&longitude=121.05')
  })

  it('shows the travel notice for heavy rain chances (informational only)', async () => {
    serve(sampleResponse({ rain: 80 }))
    render(<WeatherCard />)
    expect(await screen.findByRole('note')).toHaveTextContent('Weather may affect travel. Check official advisories.')
  })

  it('shows the travel notice for strong wind', async () => {
    serve(sampleResponse({ wind: 45 }))
    render(<WeatherCard />)
    expect(await screen.findByRole('note')).toBeInTheDocument()
  })

  it('reuses weather saved less than 30 minutes ago without a request', async () => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: CACHE_VERSION,
        source: 'default',
        fetchedAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
        forecast: parseForecast(sampleResponse()),
      }),
    )
    const fetchFn = serve()
    render(<WeatherCard />)
    expect(await screen.findByText('31°C')).toBeInTheDocument()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('shows saved weather with an offline note when the request fails', async () => {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: CACHE_VERSION,
        source: 'default',
        fetchedAt: new Date(NOW.getTime() - 3 * 60 * 60_000).toISOString(),
        forecast: parseForecast(sampleResponse()),
      }),
    )
    render(<WeatherCard />) // fetch fails (src/test/setup.ts)
    expect(await screen.findByText('Offline: showing the last saved weather.')).toBeInTheDocument()
    expect(screen.getByText('31°C')).toBeInTheDocument()
  })

  it('shows a friendly message with Try again when nothing is saved', async () => {
    render(<WeatherCard />)
    expect(await screen.findByText(/The weather is not available right now/)).toBeInTheDocument()
    serve()
    await userEvent.click(screen.getByRole('button', { name: 'Load the weather again' }))
    expect(await screen.findByText('31°C')).toBeInTheDocument()
  })

  it('uses the resident location when asked, rounded and never saved', async () => {
    mockGeolocation(false)
    const fetchFn = serve()
    render(<WeatherCard />)
    await screen.findByText('31°C')
    await userEvent.click(screen.getByRole('button', { name: 'Use my location' }))
    expect(await screen.findByText('Your current location')).toBeInTheDocument()
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2))
    expect(String(fetchFn.mock.calls[1][0])).toContain('latitude=13.88&longitude=121.01')
    expect(screen.getByText(/rounded to about 1 km/)).toBeInTheDocument()
    expect(localStorage.getItem(PLACE_KEY)).toBe('device')
    expect(localStorage.getItem(CACHE_KEY)).not.toMatch(/13\.87|13\.88|121\.01|latitude|longitude/)

    await userEvent.click(screen.getByRole('button', { name: 'Use Cuenca town centre' }))
    expect(await screen.findByText('Cuenca town centre')).toBeInTheDocument()
    expect(localStorage.getItem(PLACE_KEY)).toBe('default')
  })

  it('uses the device location automatically only when the browser already allows it', async () => {
    mockGeolocation(true)
    const fetchFn = serve()
    render(<WeatherCard />)
    expect(await screen.findByText('Your current location')).toBeInTheDocument()
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1))
    expect(String(fetchFn.mock.calls[0][0])).toContain('latitude=13.88&longitude=121.01')
  })

  it('respects a resident who chose the town centre', async () => {
    mockGeolocation(true)
    localStorage.setItem(PLACE_KEY, 'default')
    const fetchFn = serve()
    render(<WeatherCard />)
    expect(await screen.findByText('31°C')).toBeInTheDocument()
    expect(String(fetchFn.mock.calls[0][0])).toContain('latitude=13.91&longitude=121.05')
  })

  it('shows Filipino labels', async () => {
    await i18n.changeLanguage('fil')
    serve(sampleResponse({ code: 95, rain: 90 }))
    render(<WeatherCard />)
    expect(await screen.findByRole('region', { name: 'Panahon' })).toBeInTheDocument()
    expect(await screen.findByText('Kulog at kidlat')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('Maaaring makaapekto ang panahon sa pagbiyahe.')
    expect(screen.getByText(/Datos ng panahon mula sa/)).toBeInTheDocument()
  })
})
