import {
  CircleHelp,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudOff,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  Droplets,
  ExternalLink,
  LocateFixed,
  MapPin,
  Moon,
  Sun,
  Thermometer,
  TriangleAlert,
  Umbrella,
  Wind,
  type LucideIcon,
} from 'lucide-react'
import { createElement, useCallback, useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { localeFor } from '../i18n'
import { formatDateTime } from '../lib/format'
import { CUENCA_CENTER, type LatLng } from '../lib/geo/cuenca'
import {
  OPEN_METEO_CREDIT_URL,
  PAGASA_URL,
  TIME_ZONE,
  geolocationSupported,
  getCoarsePosition,
  loadWeather,
  locationPermissionGranted,
  readPlace,
  splitDays,
  travelNotice,
  weatherCondition,
  writePlace,
  type ConditionKey,
  type DayForecast,
  type WeatherResult,
  type WeatherSource,
} from '../lib/weather/weather'

type CardState = { status: 'loading' } | { status: 'ok'; result: WeatherResult } | { status: 'error' }

const ICONS: Record<ConditionKey, LucideIcon> = {
  clear: Sun,
  mainlyClear: CloudSun,
  partlyCloudy: CloudSun,
  overcast: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  heavyRain: CloudRainWind,
  showers: CloudRainWind,
  snow: CloudSnow,
  thunderstorm: CloudLightning,
  unknown: CircleHelp,
}

function conditionIcon(condition: ConditionKey, isDay: boolean): LucideIcon {
  if (!isDay && condition === 'clear') return Moon
  if (!isDay && (condition === 'mainlyClear' || condition === 'partlyCloudy')) return CloudMoon
  return ICONS[condition]
}

/** The condition icon (decorative: the label is shown next to it). */
function WeatherIcon({ condition, isDay, size, className }: { condition: ConditionKey; isDay: boolean; size: number; className?: string }) {
  return createElement(conditionIcon(condition, isDay), { size, className, 'aria-hidden': true })
}

const round = (value: number) => Math.round(value)

/** Weather on the resident Home (Open-Meteo). Informational only. */
export function WeatherCard() {
  const { t, i18n } = useTranslation()
  const [place, setPlace] = useState<WeatherSource>('default')
  const [state, setState] = useState<CardState>({ status: 'loading' })
  const [locating, setLocating] = useState(false)
  const [locationFailed, setLocationFailed] = useState(false)
  // The device location stays in memory only (never stored).
  const coords = useRef<LatLng | null>(null)
  const mounted = useRef(true)

  const load = useCallback(async (source: WeatherSource, at: LatLng, force: boolean) => {
    setState((s) => (s.status === 'ok' ? s : { status: 'loading' }))
    try {
      const result = await loadWeather({ source, coords: at, force })
      if (mounted.current) setState({ status: 'ok', result })
    } catch {
      if (mounted.current) setState({ status: 'error' })
    }
  }, [])

  // First load: the device location only if the browser already allows it
  // and the resident has not chosen the town centre; no prompt on page load.
  useEffect(() => {
    mounted.current = true
    void (async () => {
      if (readPlace() !== 'default' && (await locationPermissionGranted())) {
        const position = await getCoarsePosition()
        if (!mounted.current) return
        if (position) {
          coords.current = position
          setPlace('device')
          await load('device', position, false)
          return
        }
      }
      if (mounted.current) await load('default', CUENCA_CENTER, false)
    })()
    return () => {
      mounted.current = false
    }
  }, [load])

  const reload = useCallback(() => {
    void load(coords.current ? 'device' : 'default', coords.current ?? CUENCA_CENTER, false)
  }, [load])

  // Try again automatically when the connection returns.
  useEffect(() => {
    window.addEventListener('online', reload)
    return () => window.removeEventListener('online', reload)
  }, [reload])

  async function chooseMyLocation() {
    setLocating(true)
    setLocationFailed(false)
    const position = await getCoarsePosition()
    if (!mounted.current) return
    setLocating(false)
    if (!position) {
      setLocationFailed(true)
      return
    }
    coords.current = position
    setPlace('device')
    writePlace('device')
    await load('device', position, true)
  }

  function chooseTownCentre() {
    coords.current = null
    setPlace('default')
    setLocationFailed(false)
    writePlace('default')
    void load('default', CUENCA_CENTER, false)
  }

  const locale = localeFor(i18n.language)
  const dayName = (date: string) =>
    new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: TIME_ZONE }).format(
      new Date(`${date}T12:00:00+08:00`),
    )
  const shownPlace = state.status === 'ok' ? state.result.source : place

  return (
    <div className="stack-tight">
      <section className="card stack-tight weather" aria-labelledby="weather-title">
        <div className="weather__header">
          <h2 id="weather-title">{t('resident.weather.title')}</h2>
          <p className="muted small with-icon">
            <MapPin size={16} aria-hidden="true" />
            <span>{t(`resident.weather.place.${shownPlace}`)}</span>
          </p>
        </div>

        {state.status === 'loading' && (
          <p className="muted" role="status">
            {t('resident.weather.loading')}
          </p>
        )}

        {state.status === 'error' && (
          <div className="stack-tight">
            <p className="alert alert--warning with-icon" role="status">
              <CloudOff size={18} aria-hidden="true" />
              <span>{t('resident.weather.unavailable')}</span>
            </p>
            <div className="button-row">
              <button type="button" className="button button--small" onClick={reload}>
                {t('resident.weather.retry')}
              </button>
            </div>
          </div>
        )}

        {state.status === 'ok' && <WeatherDetails result={state.result} dayName={dayName} />}

        <div className="button-row">
          {place === 'default' && geolocationSupported() && (
            <button type="button" className="button button--small with-icon" onClick={chooseMyLocation} disabled={locating}>
              <LocateFixed size={16} aria-hidden="true" />
              <span>{locating ? t('resident.weather.locating') : t('resident.weather.useMyLocation')}</span>
            </button>
          )}
          {place === 'device' && (
            <button type="button" className="button button--small with-icon" onClick={chooseTownCentre}>
              <MapPin size={16} aria-hidden="true" />
              <span>{t('resident.weather.useTownCentre')}</span>
            </button>
          )}
        </div>
        {locationFailed && (
          <p className="muted small" role="status">
            {t('resident.weather.locationFailed')}
          </p>
        )}
        {place === 'device' && <p className="muted small">{t('resident.weather.deviceNote')}</p>}
      </section>

      <p className="weather-credits small">
        <a href={PAGASA_URL} target="_blank" rel="noopener noreferrer" className="with-icon">
          <span>{t('resident.weather.pagasa')}</span>
          <ExternalLink size={14} aria-hidden="true" />
          <span className="visually-hidden">{t('resident.weather.opensInNewTab')}</span>
        </a>
        <span className="muted">
          <Trans
            i18nKey="resident.weather.credit"
            components={{ siteLink: <a href={OPEN_METEO_CREDIT_URL} target="_blank" rel="noopener noreferrer" /> }}
          />
        </span>
      </p>
    </div>
  )
}

function WeatherDetails({ result, dayName }: { result: WeatherResult; dayName: (date: string) => string }) {
  const { t } = useTranslation()
  const { current } = result.forecast
  const { today, next } = splitDays(result.forecast)
  const condition = weatherCondition(current.code)
  const percent = (value: number | null | undefined) =>
    value == null ? t('resident.weather.noData') : t('resident.weather.percent', { value: round(value) })

  return (
    <>
      <div className="weather__now">
        <WeatherIcon condition={condition} isDay={current.isDay} size={56} className="weather__icon" />
        <div className="weather__now-text">
          <p className="weather__temp">
            <span className="visually-hidden">{t('resident.weather.currentTemperature')}: </span>
            {t('resident.weather.temperature', { value: round(current.temperature) })}
          </p>
          <p className="weather__condition">{t(`resident.weather.condition.${condition}`)}</p>
          <p className="muted small">{t('resident.weather.feelsLike', { value: round(current.feelsLike) })}</p>
        </div>
      </div>

      <dl className="weather__facts">
        <div>
          <dt className="with-icon">
            <Droplets size={16} aria-hidden="true" />
            <span>{t('resident.weather.humidity')}</span>
          </dt>
          <dd>{percent(current.humidity)}</dd>
        </div>
        <div>
          <dt className="with-icon">
            <Wind size={16} aria-hidden="true" />
            <span>{t('resident.weather.wind')}</span>
          </dt>
          <dd>{t('resident.weather.windValue', { value: round(current.windSpeed) })}</dd>
        </div>
        <div>
          <dt className="with-icon">
            <Umbrella size={16} aria-hidden="true" />
            <span>{t('resident.weather.rainChance')}</span>
          </dt>
          <dd>{percent(today?.rainChance)}</dd>
        </div>
        <div>
          <dt className="with-icon">
            <Thermometer size={16} aria-hidden="true" />
            <span>{t('resident.weather.highLow')}</span>
          </dt>
          <dd>
            {today
              ? t('resident.weather.highLowValue', { max: round(today.max), min: round(today.min) })
              : t('resident.weather.noData')}
          </dd>
        </div>
      </dl>

      {travelNotice(result.forecast, today) && (
        <p className="alert alert--warning with-icon weather__notice" role="note">
          <TriangleAlert size={18} aria-hidden="true" />
          <strong>{t('resident.weather.travelNotice')}</strong>
        </p>
      )}

      {next.length > 0 && (
        <>
          <h3 className="weather__subtitle">{t('resident.weather.nextDays')}</h3>
          <ul className="weather__days" aria-label={t('resident.weather.forecastList')}>
            {next.map((day) => (
              <ForecastDay key={day.date} day={day} name={dayName(day.date)} />
            ))}
          </ul>
        </>
      )}

      <p className="muted small">{t('resident.weather.lastUpdated', { time: formatDateTime(result.fetchedAt) })}</p>
      {result.offline && (
        <p className="alert alert--warning with-icon small" role="status">
          <CloudOff size={16} aria-hidden="true" />
          <span>{t('resident.weather.offline')}</span>
        </p>
      )}
    </>
  )
}

function ForecastDay({ day, name }: { day: DayForecast; name: string }) {
  const { t } = useTranslation()
  const condition = weatherCondition(day.code)
  return (
    <li className="weather__day">
      <strong>{name}</strong>
      <WeatherIcon condition={condition} isDay size={28} />
      <span>{t(`resident.weather.condition.${condition}`)}</span>
      <span>
        <span aria-hidden="true">{t('resident.weather.dayHighLow', { max: round(day.max), min: round(day.min) })}</span>
        <span className="visually-hidden">
          {t('resident.weather.dayHighLowLong', { max: round(day.max), min: round(day.min) })}
        </span>
      </span>
      {day.rainChance != null && (
        <span className="muted small">{t('resident.weather.dayRain', { value: round(day.rainChance) })}</span>
      )}
    </li>
  )
}
