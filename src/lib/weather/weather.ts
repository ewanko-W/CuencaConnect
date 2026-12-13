/**
 * Weather card (resident Home): Open-Meteo forecast, no API key.
 *
 * The place is fixed: the Cuenca town centre (CUENCA_CENTER). The device
 * location is never used, so nothing about the resident's whereabouts is
 * sent to Open-Meteo or stored.
 *
 * The same request and rules are documented in the README ("Weather card")
 * so the Flutter app can reuse them.
 */
import { CUENCA_CENTER, type LatLng } from '../geo/cuenca'

export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast'
export const OPEN_METEO_CREDIT_URL = 'https://open-meteo.com/'
export const PAGASA_URL = 'https://www.pagasa.dost.gov.ph'

export const CACHE_KEY = 'cc.weather.v2'
/** Keys from the earlier version (device location option); removed on load. */
export const LEGACY_KEYS = ['cc.weather.v1', 'cc.weather.place'] as const
export const CACHE_VERSION = 2
/** Reuse a response for 30 minutes (far below the free limit). */
export const CACHE_TTL_MS = 30 * 60 * 1000
/** When a request fails, saved weather is shown for at most 24 hours. */
export const MAX_OFFLINE_AGE_MS = 24 * 60 * 60 * 1000
export const REQUEST_TIMEOUT_MS = 10_000
/** Today plus the next six days (the sliding forecast on Home). */
export const FORECAST_DAYS = 7
export const NEXT_DAYS = 6
export const RAIN_NOTICE_PERCENT = 70
export const WIND_NOTICE_KMH = 40
export const TIME_ZONE = 'Asia/Manila'

export const CONDITION_KEYS = [
  'clear',
  'mainlyClear',
  'partlyCloudy',
  'overcast',
  'fog',
  'drizzle',
  'rain',
  'heavyRain',
  'showers',
  'snow',
  'thunderstorm',
  'unknown',
] as const
export type ConditionKey = (typeof CONDITION_KEYS)[number]

/** Maps a WMO weather code (Open-Meteo `weather_code`) to a short condition. */
export function weatherCondition(code: number | null | undefined): ConditionKey {
  if (typeof code !== 'number' || !Number.isInteger(code)) return 'unknown'
  if (code === 0) return 'clear'
  if (code === 1) return 'mainlyClear'
  if (code === 2) return 'partlyCloudy'
  if (code === 3) return 'overcast'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 57) return 'drizzle'
  if (code === 61 || code === 63 || code === 66 || code === 67) return 'rain'
  if (code === 65 || code === 82) return 'heavyRain'
  if (code === 80 || code === 81) return 'showers'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95 && code <= 99) return 'thunderstorm'
  return 'unknown'
}

export interface CurrentWeather {
  time: string
  temperature: number
  feelsLike: number
  humidity: number
  windSpeed: number
  code: number
  isDay: boolean
}

export interface DayForecast {
  /** Calendar date in Manila time, e.g. "2026-12-05". */
  date: string
  code: number
  max: number
  min: number
  /** Highest chance of rain that day, in percent; null when unknown. */
  rainChance: number | null
}

export interface Forecast {
  current: CurrentWeather
  days: DayForecast[]
}

export interface CachedWeather {
  version: typeof CACHE_VERSION
  fetchedAt: string
  forecast: Forecast
}

export interface WeatherResult {
  forecast: Forecast
  fetchedAt: string
  /** True when the request failed and saved weather is shown instead. */
  offline: boolean
}

export class WeatherUnavailableError extends Error {
  constructor() {
    super('Weather is not available.')
    this.name = 'WeatherUnavailableError'
  }
}

/** Two decimals (about 1 km), the precision of the request. */
export function roundCoord(value: number): number {
  return Math.round(value * 100) / 100
}

export function forecastUrl(coords: LatLng): string {
  const params = new URLSearchParams({
    latitude: roundCoord(coords.lat).toFixed(2),
    longitude: roundCoord(coords.lng).toFixed(2),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    wind_speed_unit: 'kmh',
    timezone: TIME_ZONE,
    forecast_days: String(FORECAST_DAYS),
  })
  return `${OPEN_METEO_URL}?${params.toString()}`
}

function num(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Malformed weather data.')
  return value
}

function arr(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Malformed weather data.')
  return value
}

/** Keeps only what the card shows (no coordinates); throws on malformed data. */
export function parseForecast(json: unknown): Forecast {
  const data = json as { current?: Record<string, unknown>; daily?: Record<string, unknown> } | null
  if (!data || typeof data !== 'object' || !data.current || !data.daily) throw new Error('Malformed weather data.')
  const c = data.current
  const current: CurrentWeather = {
    time: typeof c.time === 'string' ? c.time : '',
    temperature: num(c.temperature_2m),
    feelsLike: num(c.apparent_temperature),
    humidity: num(c.relative_humidity_2m),
    windSpeed: num(c.wind_speed_10m),
    code: num(c.weather_code),
    isDay: c.is_day !== 0,
  }
  const d = data.daily
  const dates = arr(d.time)
  const codes = arr(d.weather_code)
  const maxes = arr(d.temperature_2m_max)
  const mins = arr(d.temperature_2m_min)
  const rain = Array.isArray(d.precipitation_probability_max) ? d.precipitation_probability_max : []
  const days: DayForecast[] = dates.map((date, i) => {
    if (typeof date !== 'string') throw new Error('Malformed weather data.')
    const chance = rain[i]
    return {
      date,
      code: num(codes[i]),
      max: num(maxes[i]),
      min: num(mins[i]),
      rainChance: typeof chance === 'number' && Number.isFinite(chance) ? chance : null,
    }
  })
  return { current, days }
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>

export async function fetchForecast(coords: LatLng = CUENCA_CENTER, fetchFn: FetchFn = (...args) => fetch(...args)): Promise<Forecast> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchFn(forecastUrl(coords), {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) throw new Error(`Weather request failed (${response.status}).`)
    return parseForecast(await response.json())
  } finally {
    clearTimeout(timer)
  }
}

/** localStorage, or null where it is unavailable (private mode, tests). */
export function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readCache(storage: Storage | null = defaultStorage()): CachedWeather | null {
  try {
    const raw = storage?.getItem(CACHE_KEY)
    if (!raw) return null
    const entry = JSON.parse(raw) as CachedWeather
    if (
      entry?.version !== CACHE_VERSION ||
      Number.isNaN(Date.parse(entry.fetchedAt)) ||
      !entry.forecast?.current ||
      !Array.isArray(entry.forecast.days)
    ) {
      return null
    }
    return entry
  } catch {
    return null
  }
}

export function writeCache(entry: CachedWeather, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify(entry))
  } catch {
    // Storage full or blocked: the card still works without a cache.
  }
}

function ageMs(entry: CachedWeather, now: Date): number {
  return now.getTime() - Date.parse(entry.fetchedAt)
}

/** Less than 30 minutes old. */
export function isFresh(entry: CachedWeather, now: Date): boolean {
  const age = ageMs(entry, now)
  return age >= 0 && age < CACHE_TTL_MS
}

/** Saved weather may stand in for a failed request for up to 24 hours. */
export function isUsableOffline(entry: CachedWeather, now: Date): boolean {
  const age = ageMs(entry, now)
  return age >= 0 && age < MAX_OFFLINE_AGE_MS
}

export interface LoadOptions {
  now?: Date
  storage?: Storage | null
  fetchFn?: FetchFn
  /** Skip a fresh cache. */
  force?: boolean
}

/** Weather for the Cuenca town centre: from the cache if fresh, else Open-Meteo. */
export async function loadWeather({
  now = new Date(),
  storage = defaultStorage(),
  fetchFn,
  force = false,
}: LoadOptions = {}): Promise<WeatherResult> {
  const cached = readCache(storage)
  if (!force && cached && isFresh(cached, now)) {
    return { forecast: cached.forecast, fetchedAt: cached.fetchedAt, offline: false }
  }
  try {
    const forecast = await fetchForecast(CUENCA_CENTER, fetchFn)
    const entry: CachedWeather = { version: CACHE_VERSION, fetchedAt: now.toISOString(), forecast }
    writeCache(entry, storage)
    return { forecast, fetchedAt: entry.fetchedAt, offline: false }
  } catch {
    if (cached && isUsableOffline(cached, now)) {
      return { forecast: cached.forecast, fetchedAt: cached.fetchedAt, offline: true }
    }
    throw new WeatherUnavailableError()
  }
}

/** Today's date in Manila, e.g. "2026-12-05". */
export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** Today's forecast (if still in the data) and the next 6 days. */
export function splitDays(forecast: Forecast, now: Date = new Date()): { today: DayForecast | null; next: DayForecast[] } {
  const today = manilaToday(now)
  return {
    today: forecast.days.find((day) => day.date === today) ?? null,
    next: forecast.days.filter((day) => day.date > today).slice(0, NEXT_DAYS),
  }
}

/** Tomorrow's date in Manila (the first card of the sliding forecast). */
export function manilaTomorrow(now: Date = new Date()): string {
  return manilaToday(new Date(now.getTime() + 24 * 60 * 60 * 1000))
}

/** Informational travel notice only; never triggers an emergency alert. */
export function travelNotice(forecast: Forecast, today: DayForecast | null): boolean {
  const rainy = today?.rainChance != null && today.rainChance >= RAIN_NOTICE_PERCENT
  const windy = forecast.current.windSpeed >= WIND_NOTICE_KMH
  return rainy || windy
}

/** Removes entries left by the earlier version of the card. */
export function removeLegacyWeatherKeys(storage: Storage | null = defaultStorage()): void {
  try {
    for (const key of LEGACY_KEYS) storage?.removeItem(key)
  } catch {
    // Storage blocked: nothing to clean up.
  }
}
