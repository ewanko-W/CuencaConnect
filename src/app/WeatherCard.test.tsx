import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { CACHE_KEY, CACHE_VERSION, parseForecast } from '../lib/weather/weather'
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

function savedWeather(minutesOld: number) {
  localStorage.setItem(
    CACHE_KEY,
    JSON.stringify({
      version: CACHE_VERSION,
      fetchedAt: new Date(NOW.getTime() - minutesOld * 60_000).toISOString(),
      forecast: parseForecast(sampleResponse()),
    }),
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'geolocation')
})

describe('WeatherCard', () => {
  it('shows the greeting, the current weather, today, the next 6 days, and the credits', async () => {
    const fetchFn = serve()
    render(<WeatherCard name="Carl" />)
    // 2 PM in Manila: the greeting is the page heading, outside the weather region.
    const greeting = screen.getByRole('heading', { level: 1 })
    expect(greeting).toHaveTextContent('Good Afternoon, Carl')
    const card = await screen.findByRole('region', { name: 'Weather in Cuenca' })
    expect(card).not.toContainElement(greeting)
    expect(await within(card).findByText('31°C')).toBeInTheDocument()
    expect(within(card).getByText('Partly cloudy')).toBeInTheDocument()
    expect(within(card).getByText('Feels like 35°C')).toBeInTheDocument()
    const facts = within(card)
      .getAllByRole('term')
      .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`)
    expect(facts).toEqual([
      'Humidity: 74%',
      'Wind: 12 km/h',
      'Chance of rain: 40%',
      "Today's high and low: 32°C / 25°C",
    ])
    expect(within(card).getByRole('heading', { name: 'Next 6 Days' })).toBeInTheDocument()
    const days = within(within(card).getByRole('list', { name: '6-day forecast' })).getAllByRole('listitem')
    expect(days).toHaveLength(6)
    expect(days[0]).toHaveTextContent(/^Tomorrow/)
    expect(days[0]).toHaveTextContent('Dec 6')
    expect(days[0]).toHaveTextContent(/Rain/)
    expect(days[0]).toHaveTextContent('High 31°C, low 25°C')
    expect(days[0]).toHaveTextContent('Rain 65%')
    expect(days[1]).toHaveTextContent(/^Mon/)
    expect(days[5]).toHaveTextContent(/^Fri/)
    expect(days[5]).toHaveTextContent('Clear')
    expect(within(card).getByText(/^Last updated:/)).toBeInTheDocument()
    expect(within(card).queryByRole('note')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View PAGASA advisories/ })).toHaveAttribute('href', 'https://www.pagasa.dost.gov.ph')
    expect(screen.getByRole('link', { name: 'Open-Meteo.com' })).toHaveAttribute('href', 'https://open-meteo.com/')
    expect(screen.getByText(/Weather data by/)).toBeInTheDocument()
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(String(fetchFn.mock.calls[0][0])).toContain('latitude=13.91&longitude=121.05')
    expect(String(fetchFn.mock.calls[0][0])).toContain('forecast_days=7')
  })

  it.each([
    ['2026-12-04T23:00:00Z', 'Good Morning, Carl'], // 7 AM in Manila
    ['2026-12-05T12:00:00Z', 'Good Evening, Carl'], // 8 PM in Manila
  ])('greets by the time of day in Manila (%s)', (iso, text) => {
    vi.setSystemTime(new Date(iso))
    render(<WeatherCard name="Carl" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(text)
  })

  it('slides the forecast with the arrow buttons when the days do not fit', async () => {
    serve()
    // jsdom has no layout: pretend the list is 300 px wide and 660 px long.
    const sizes = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300)
    const widths = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(660)
    let left = 0
    const position = vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(() => left)
    const scrollBy = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
      left = Math.min(Math.max(left + (options.left ?? 0), 0), 360)
      this.dispatchEvent(new Event('scroll'))
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollBy', { configurable: true, value: scrollBy })
    try {
      render(<WeatherCard name="Carl" />)
      const list = await screen.findByRole('list', { name: '6-day forecast' })
      const earlier = await screen.findByRole('button', { name: 'Show earlier days' })
      const later = screen.getByRole('button', { name: 'Show later days' })
      expect(earlier).toBeDisabled()
      expect(later).toBeEnabled()
      expect(list).toHaveAttribute('tabindex', '0')
      await userEvent.click(later)
      expect(scrollBy).toHaveBeenCalledWith({ left: 255, behavior: 'smooth' })
      expect(earlier).toBeEnabled()
      await userEvent.click(later)
      expect(later).toBeDisabled()
      await userEvent.click(earlier)
      expect(scrollBy).toHaveBeenLastCalledWith({ left: -255, behavior: 'smooth' })
      expect(later).toBeEnabled()
    } finally {
      sizes.mockRestore()
      widths.mockRestore()
      position.mockRestore()
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollBy')
    }
  })

  it('shows no slide buttons when every day fits', async () => {
    serve()
    render(<WeatherCard name="Carl" />)
    const list = await screen.findByRole('list', { name: '6-day forecast' })
    expect(list).not.toHaveAttribute('tabindex')
    expect(screen.queryByRole('button', { name: 'Show later days' })).not.toBeInTheDocument()
  })

  it('shows the travel notice for heavy rain chances (informational only)', async () => {
    serve(sampleResponse({ rain: 80 }))
    render(<WeatherCard name="Carl" />)
    expect(await screen.findByRole('note')).toHaveTextContent('Weather may affect travel. Check official advisories.')
  })

  it('shows the travel notice for strong wind', async () => {
    serve(sampleResponse({ wind: 45 }))
    render(<WeatherCard name="Carl" />)
    expect(await screen.findByRole('note')).toBeInTheDocument()
  })

  it('reuses weather saved less than 30 minutes ago without a request', async () => {
    savedWeather(10)
    const fetchFn = serve()
    render(<WeatherCard name="Carl" />)
    expect(await screen.findByText('31°C')).toBeInTheDocument()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('shows saved weather with an offline note when the request fails', async () => {
    savedWeather(3 * 60)
    render(<WeatherCard name="Carl" />) // fetch fails (src/test/setup.ts)
    expect(await screen.findByText('Offline: showing the last saved weather.')).toBeInTheDocument()
    expect(screen.getByText('31°C')).toBeInTheDocument()
  })

  it('shows a friendly message with Try again when nothing is saved', async () => {
    render(<WeatherCard name="Carl" />)
    expect(await screen.findByText(/The weather is not available right now/)).toBeInTheDocument()
    serve()
    await userEvent.click(screen.getByRole('button', { name: 'Load the Weather Again' }))
    expect(await screen.findByText('31°C')).toBeInTheDocument()
  })

  it('always uses the Cuenca town centre and never asks for the device location', async () => {
    const getCurrentPosition = vi.fn()
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } })
    localStorage.setItem('cc.weather.place', 'device')
    localStorage.setItem('cc.weather.v1', '{}')
    const fetchFn = serve()
    render(<WeatherCard name="Carl" />)
    expect(await screen.findByText('31°C')).toBeInTheDocument()
    expect(String(fetchFn.mock.calls[0][0])).toContain('latitude=13.91&longitude=121.05')
    expect(getCurrentPosition).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /location/i })).not.toBeInTheDocument()
    expect(localStorage.getItem('cc.weather.place')).toBeNull()
    expect(localStorage.getItem('cc.weather.v1')).toBeNull()
  })

  it('shows Filipino labels', async () => {
    await i18n.changeLanguage('fil')
    serve(sampleResponse({ code: 95, rain: 90 }))
    render(<WeatherCard name="Carl" />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Magandang Hapon, Carl')
    expect(await screen.findByRole('region', { name: 'Panahon sa Cuenca' })).toBeInTheDocument()
    expect(await screen.findByRole('list', { name: 'Taya ng panahon sa 6 na araw' })).toBeInTheDocument()
    expect(screen.getByText('Bukas')).toBeInTheDocument()
    expect((await screen.findAllByText('Kulog at kidlat')).length).toBeGreaterThan(0)
    expect(screen.getByRole('note')).toHaveTextContent('Maaaring makaapekto ang panahon sa pagbiyahe.')
    expect(screen.getByText(/Datos ng panahon mula sa/)).toBeInTheDocument()
  })
})
