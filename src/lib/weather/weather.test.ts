import { describe, expect, it, vi } from 'vitest'
import { sampleResponse } from '../../test/weatherFixture'
import { CUENCA_CENTER } from '../geo/cuenca'
import {
  CACHE_KEY,
  CACHE_TTL_MS,
  CACHE_VERSION,
  type CachedWeather,
  type Forecast,
  WeatherUnavailableError,
  forecastUrl,
  isFresh,
  isUsableOffline,
  loadWeather,
  manilaToday,
  parseForecast,
  readCache,
  readPlace,
  splitDays,
  travelNotice,
  weatherCondition,
  writeCache,
  writePlace,
} from './weather'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}

const NOW = new Date('2026-12-05T06:00:00Z') // 2 PM in Manila
const FORECAST: Forecast = parseForecast(sampleResponse())

function entry(overrides: Partial<CachedWeather> = {}): CachedWeather {
  return { version: CACHE_VERSION, source: 'default', fetchedAt: NOW.toISOString(), forecast: FORECAST, ...overrides }
}

const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
const okFetch = (body: unknown = sampleResponse()) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }))
const failingFetch = () => vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')))

describe('weatherCondition (WMO weather_code)', () => {
  it.each([
    [0, 'clear'],
    [1, 'mainlyClear'],
    [2, 'partlyCloudy'],
    [3, 'overcast'],
    [45, 'fog'],
    [48, 'fog'],
    [51, 'drizzle'],
    [53, 'drizzle'],
    [55, 'drizzle'],
    [56, 'drizzle'],
    [57, 'drizzle'],
    [61, 'rain'],
    [63, 'rain'],
    [66, 'rain'],
    [67, 'rain'],
    [65, 'heavyRain'],
    [82, 'heavyRain'],
    [80, 'showers'],
    [81, 'showers'],
    [71, 'snow'],
    [77, 'snow'],
    [85, 'snow'],
    [86, 'snow'],
    [95, 'thunderstorm'],
    [96, 'thunderstorm'],
    [99, 'thunderstorm'],
  ])('maps %i to %s', (code, key) => {
    expect(weatherCondition(code)).toBe(key)
  })

  it.each([4, 50, 60, 100, -1, 2.5, Number.NaN, null, undefined])('maps %s to unknown', (code) => {
    expect(weatherCondition(code as number | null | undefined)).toBe('unknown')
  })
})

describe('forecastUrl', () => {
  it('rounds the coordinates to 2 decimals and asks for every field the card shows', () => {
    const url = new URL(forecastUrl({ lat: 13.912345, lng: 121.047891 }))
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast')
    expect(url.searchParams.get('latitude')).toBe('13.91')
    expect(url.searchParams.get('longitude')).toBe('121.05')
    expect(url.searchParams.get('current')).toBe(
      'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    )
    expect(url.searchParams.get('daily')).toBe(
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    )
    expect(url.searchParams.get('wind_speed_unit')).toBe('kmh')
    expect(url.searchParams.get('timezone')).toBe('Asia/Manila')
    expect(url.searchParams.get('forecast_days')).toBe('5')
    expect(url.searchParams.has('apikey')).toBe(false)
  })
})

describe('parseForecast', () => {
  it('keeps only what the card shows (no coordinates)', () => {
    expect(FORECAST.current).toEqual({
      time: '2026-12-05T14:00',
      temperature: 30.6,
      feelsLike: 35.2,
      humidity: 74,
      windSpeed: 12.4,
      code: 2,
      isDay: true,
    })
    expect(FORECAST.days).toHaveLength(5)
    expect(FORECAST.days[4].rainChance).toBeNull()
    expect(JSON.stringify(FORECAST)).not.toMatch(/latitude|longitude|13\.91|121\.05/)
  })

  it('rejects malformed data', () => {
    expect(() => parseForecast(null)).toThrow()
    expect(() => parseForecast({ current: {} })).toThrow()
    const bad = sampleResponse()
    ;(bad.current as Record<string, unknown>).temperature_2m = 'hot'
    expect(() => parseForecast(bad)).toThrow()
  })
})

describe('cache', () => {
  it('round-trips through storage', () => {
    const storage = memoryStorage()
    writeCache(entry(), storage)
    expect(readCache(storage)).toEqual(entry())
  })

  it('ignores corrupt or outdated entries and storage that throws', () => {
    const storage = memoryStorage()
    storage.setItem(CACHE_KEY, '{not json')
    expect(readCache(storage)).toBeNull()
    storage.setItem(CACHE_KEY, JSON.stringify({ ...entry(), version: 0 }))
    expect(readCache(storage)).toBeNull()
    const broken = {
      ...memoryStorage(),
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      },
    } as Storage
    expect(readCache(broken)).toBeNull()
    expect(() => writeCache(entry(), broken)).not.toThrow()
  })

  it('is fresh for 30 minutes, for the same place only', () => {
    expect(isFresh(entry({ fetchedAt: minutesAgo(29) }), 'default', NOW)).toBe(true)
    expect(isFresh(entry({ fetchedAt: minutesAgo(30) }), 'default', NOW)).toBe(false)
    expect(isFresh(entry({ fetchedAt: minutesAgo(31) }), 'default', NOW)).toBe(false)
    expect(isFresh(entry({ fetchedAt: minutesAgo(5) }), 'device', NOW)).toBe(false)
    expect(isFresh(entry({ fetchedAt: minutesAgo(-5) }), 'default', NOW)).toBe(false)
    expect(CACHE_TTL_MS).toBe(30 * 60 * 1000)
  })

  it('may stand in for a failed request for up to 24 hours', () => {
    expect(isUsableOffline(entry({ fetchedAt: minutesAgo(23 * 60) }), NOW)).toBe(true)
    expect(isUsableOffline(entry({ fetchedAt: minutesAgo(24 * 60) }), NOW)).toBe(false)
  })

  it('remembers only the choice of place', () => {
    const storage = memoryStorage()
    expect(readPlace(storage)).toBeNull()
    writePlace('device', storage)
    expect(readPlace(storage)).toBe('device')
    storage.setItem('cc.weather.place', '13.9,121.0')
    expect(readPlace(storage)).toBeNull()
  })
})

describe('loadWeather', () => {
  it('uses a fresh cache without a request', async () => {
    const storage = memoryStorage()
    writeCache(entry({ fetchedAt: minutesAgo(10) }), storage)
    const fetchFn = okFetch()
    const result = await loadWeather({ source: 'default', coords: CUENCA_CENTER, now: NOW, storage, fetchFn })
    expect(fetchFn).not.toHaveBeenCalled()
    expect(result).toMatchObject({ offline: false, source: 'default', fetchedAt: minutesAgo(10) })
  })

  it('fetches and saves when the cache is older than 30 minutes', async () => {
    const storage = memoryStorage()
    writeCache(entry({ fetchedAt: minutesAgo(45) }), storage)
    const fetchFn = okFetch(sampleResponse({ wind: 20 }))
    const result = await loadWeather({ source: 'default', coords: CUENCA_CENTER, now: NOW, storage, fetchFn })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledWith(
      expect.stringContaining('latitude=13.91&longitude=121.05'),
      expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' }),
    )
    expect(result.forecast.current.windSpeed).toBe(20)
    expect(readCache(storage)?.fetchedAt).toBe(NOW.toISOString())
  })

  it('fetches when forced or when the cache is for the other place', async () => {
    const storage = memoryStorage()
    writeCache(entry({ fetchedAt: minutesAgo(1) }), storage)
    const fetchFn = okFetch()
    await loadWeather({ source: 'default', coords: CUENCA_CENTER, now: NOW, storage, fetchFn, force: true })
    await loadWeather({ source: 'device', coords: { lat: 13.92, lng: 121.06 }, now: NOW, storage, fetchFn })
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('never saves the device coordinates', async () => {
    const storage = memoryStorage()
    await loadWeather({
      source: 'device',
      coords: { lat: 13.876543, lng: 121.012345 },
      now: NOW,
      storage,
      fetchFn: okFetch(),
    })
    const saved = storage.getItem(CACHE_KEY) ?? ''
    expect(JSON.parse(saved).source).toBe('device')
    expect(saved).not.toMatch(/13\.87|121\.01|latitude|longitude|"lat"|"lng"/)
  })

  it('shows saved weather with the offline flag when the request fails', async () => {
    const storage = memoryStorage()
    writeCache(entry({ fetchedAt: minutesAgo(120) }), storage)
    const result = await loadWeather({
      source: 'default',
      coords: CUENCA_CENTER,
      now: NOW,
      storage,
      fetchFn: failingFetch(),
    })
    expect(result).toMatchObject({ offline: true, fetchedAt: minutesAgo(120) })
  })

  it('treats an error status as a failed request', async () => {
    const storage = memoryStorage()
    const fetchFn = vi.fn(async () => new Response('busy', { status: 429 }))
    await expect(loadWeather({ source: 'default', coords: CUENCA_CENTER, now: NOW, storage, fetchFn })).rejects.toBeInstanceOf(
      WeatherUnavailableError,
    )
  })

  it('throws when there is no saved weather, or it is older than 24 hours', async () => {
    const storage = memoryStorage()
    const args = { source: 'default' as const, coords: CUENCA_CENTER, now: NOW, storage, fetchFn: failingFetch() }
    await expect(loadWeather(args)).rejects.toBeInstanceOf(WeatherUnavailableError)
    writeCache(entry({ fetchedAt: minutesAgo(25 * 60) }), storage)
    await expect(loadWeather(args)).rejects.toBeInstanceOf(WeatherUnavailableError)
  })
})

describe('days and the travel notice', () => {
  it('finds today in Manila time and the next 3 days', () => {
    expect(manilaToday(new Date('2026-12-05T17:00:00Z'))).toBe('2026-12-06')
    const { today, next } = splitDays(FORECAST, NOW)
    expect(today?.date).toBe('2026-12-05')
    expect(next.map((d) => d.date)).toEqual(['2026-12-06', '2026-12-07', '2026-12-08'])
  })

  it('drops days that have passed (saved weather from yesterday)', () => {
    const { today, next } = splitDays(FORECAST, new Date('2026-12-06T02:00:00Z'))
    expect(today?.date).toBe('2026-12-06')
    expect(next.map((d) => d.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
  })

  it('shows the notice at 70% chance of rain or 40 km/h wind', () => {
    const check = (rain: number, wind: number) => {
      const forecast = parseForecast(sampleResponse({ rain, wind }))
      return travelNotice(forecast, splitDays(forecast, NOW).today)
    }
    expect(check(69, 39.9)).toBe(false)
    expect(check(70, 10)).toBe(true)
    expect(check(10, 40)).toBe(true)
    expect(travelNotice(FORECAST, null)).toBe(false)
  })
})
