import {
  ChevronLeft,
  ChevronRight,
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
import { dayPeriod } from '../lib/greeting'
import { useAsyncData } from '../lib/useAsyncData'
import {
  OPEN_METEO_CREDIT_URL,
  PAGASA_URL,
  TIME_ZONE,
  loadWeather,
  manilaTomorrow,
  removeLegacyWeatherKeys,
  splitDays,
  travelNotice,
  weatherCondition,
  type ConditionKey,
  type DayForecast,
  type WeatherResult,
} from '../lib/weather/weather'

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

interface DayLabels {
  /** "Tomorrow" for the first day, otherwise the short weekday ("Tue"). */
  name: (date: string) => string
  /** Short date ("Dec 15"). */
  date: (date: string) => string
}

/**
 * Top of the resident Home: a photo of Cuenca's hills with the greeting
 * (h1) and the current weather, then the details and the sliding forecast
 * for the next 6 days. Open-Meteo, for the Cuenca town centre only.
 * Informational only: it never creates alerts.
 */
export function WeatherCard({ name }: { name?: string }) {
  const { t, i18n } = useTranslation()
  // useAsyncData also reloads when the connection returns. loadWeather()
  // already falls back to saved weather, so an error means nothing to show.
  const weather = useAsyncData(() => {
    removeLegacyWeatherKeys()
    return loadWeather()
  }, [])

  // The clock, refreshed each minute so the greeting follows the time of day.
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const locale = localeFor(i18n.language)
  const tomorrow = manilaTomorrow(now)
  const atNoon = (date: string) => new Date(`${date}T12:00:00+08:00`)
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: TIME_ZONE })
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: TIME_ZONE })
  const labels: DayLabels = {
    name: (date) => (date === tomorrow ? t('resident.weather.tomorrow') : weekday.format(atNoon(date))),
    date: (date) => shortDate.format(atNoon(date)),
  }
  const result = weather.data

  return (
    <div className="stack-tight">
      <div className="card weather">
        <h1 className="weather__greeting">
          <span className="weather__hello">{t(`resident.home.greetingPeriod.${dayPeriod(now)}`)}</span>{' '}
          <span className="weather__name">{name}</span>
        </h1>

        <section className="weather__body" aria-labelledby="weather-title">
          <div className="weather__now">
            <h2 id="weather-title" className="weather__title">
              {t('resident.weather.title')}
            </h2>
            {result && <CurrentWeatherSummary result={result} />}
          </div>

          <div className="weather__panel">
            {weather.loading && !result && (
              <p className="muted" role="status">
                {t('resident.weather.loading')}
              </p>
            )}

            {!weather.loading && !result && weather.error && (
              <div className="stack-tight">
                <p className="alert alert--warning with-icon" role="status">
                  <CloudOff size={18} aria-hidden="true" />
                  <span>{t('resident.weather.unavailable')}</span>
                </p>
                <div className="button-row">
                  <button type="button" className="button button--small" onClick={weather.reload}>
                    {t('resident.weather.retry')}
                  </button>
                </div>
              </div>
            )}

            {result && <WeatherDetails result={result} labels={labels} />}
          </div>
        </section>
      </div>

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

/** Temperature, condition, and feels-like, on the photo (white text). */
function CurrentWeatherSummary({ result }: { result: WeatherResult }) {
  const { t } = useTranslation()
  const { current } = result.forecast
  const condition = weatherCondition(current.code)
  return (
    <div className="weather__now-text">
      <p className="weather__temp">
        <WeatherIcon condition={condition} isDay={current.isDay} size={40} className="weather__icon" />
        <span>
          <span className="visually-hidden">{t('resident.weather.currentTemperature')}: </span>
          {t('resident.weather.temperature', { value: round(current.temperature) })}
        </span>
      </p>
      <p className="weather__condition">{t(`resident.weather.condition.${condition}`)}</p>
      <p className="weather__feels">{t('resident.weather.feelsLike', { value: round(current.feelsLike) })}</p>
    </div>
  )
}

function WeatherDetails({ result, labels }: { result: WeatherResult; labels: DayLabels }) {
  const { t } = useTranslation()
  const { current } = result.forecast
  const { today, next } = splitDays(result.forecast)
  const percent = (value: number | null | undefined) =>
    value == null ? t('resident.weather.noData') : t('resident.weather.percent', { value: round(value) })

  const facts = [
    { icon: Droplets, label: t('resident.weather.humidity'), value: percent(current.humidity) },
    { icon: Wind, label: t('resident.weather.wind'), value: t('resident.weather.windValue', { value: round(current.windSpeed) }) },
    { icon: Umbrella, label: t('resident.weather.rainChance'), value: percent(today?.rainChance) },
    {
      icon: Thermometer,
      label: t('resident.weather.highLow'),
      value: today
        ? t('resident.weather.highLowValue', { max: round(today.max), min: round(today.min) })
        : t('resident.weather.noData'),
    },
  ]

  return (
    <>
      <dl className="weather__facts">
        {facts.map(({ icon, label, value }) => (
          <div key={label}>
            <dt>
              <span className="weather__fact-icon">{createElement(icon, { size: 18, 'aria-hidden': true })}</span>
              <span>{label}</span>
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {travelNotice(result.forecast, today) && (
        <p className="alert alert--warning with-icon weather__notice" role="note">
          <TriangleAlert size={18} aria-hidden="true" />
          <strong>{t('resident.weather.travelNotice')}</strong>
        </p>
      )}

      {next.length > 0 && <ForecastSlider days={next} labels={labels} />}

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

interface SliderState {
  canPrev: boolean
  canNext: boolean
  page: number
  pages: number
}

const NO_SCROLL: SliderState = { canPrev: false, canNext: false, page: 0, pages: 1 }

/** Where the list is scrolled: which buttons work and which dot is current. */
function sliderState(el: HTMLElement): SliderState {
  const max = el.scrollWidth - el.clientWidth
  if (el.clientWidth <= 0 || max <= 1) return NO_SCROLL
  const pages = Math.max(2, Math.ceil(el.scrollWidth / el.clientWidth - 0.05))
  const left = Math.min(Math.max(el.scrollLeft, 0), max)
  return {
    canPrev: left > 1,
    canNext: max - left > 1,
    page: Math.round((left / max) * (pages - 1)),
    pages,
  }
}

const sameState = (a: SliderState, b: SliderState) =>
  a.canPrev === b.canPrev && a.canNext === b.canNext && a.page === b.page && a.pages === b.pages

/**
 * The next days in a row that slides: swipe on phones, or use the arrow
 * buttons (mouse and keyboard). The list itself can also be focused and
 * scrolled with the arrow keys. Smooth scrolling is off when the device
 * asks for reduced motion.
 */
function ForecastSlider({ days, labels }: { days: DayForecast[]; labels: DayLabels }) {
  const { t } = useTranslation()
  const listRef = useRef<HTMLUListElement>(null)
  const [state, setState] = useState<SliderState>(NO_SCROLL)

  const update = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const next = sliderState(el)
    setState((prev) => (sameState(prev, next) ? prev : next))
  }, [])

  useEffect(() => {
    update()
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [update, days.length])

  const slide = (direction: 1 | -1) => {
    const el = listRef.current
    if (!el || typeof el.scrollBy !== 'function') return
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  const scrollable = state.canPrev || state.canNext

  return (
    <div className="weather__forecast">
      <div className="weather__forecast-head">
        <h3 className="weather__subtitle">{t('resident.weather.nextDays')}</h3>
        {scrollable && (
          <div className="weather__slide-buttons">
            <button
              type="button"
              className="weather__slide-button"
              aria-label={t('resident.weather.previousDays')}
              disabled={!state.canPrev}
              onClick={() => slide(-1)}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="weather__slide-button"
              aria-label={t('resident.weather.laterDays')}
              disabled={!state.canNext}
              onClick={() => slide(1)}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {/* Focusable so the list can be scrolled with the keyboard when it overflows. */}
      <ul
        ref={listRef}
        className="weather__days"
        aria-label={t('resident.weather.forecastList')}
        tabIndex={scrollable ? 0 : undefined}
        onScroll={update}
      >
        {days.map((day, index) => (
          <ForecastDay key={day.date} day={day} name={labels.name(day.date)} date={labels.date(day.date)} first={index === 0} />
        ))}
      </ul>
      {state.pages > 1 && (
        <div className="weather__dots" aria-hidden="true">
          {Array.from({ length: state.pages }, (_, i) => (
            <span key={i} className={i === state.page ? 'weather__dot weather__dot--current' : 'weather__dot'} />
          ))}
        </div>
      )}
    </div>
  )
}

function ForecastDay({ day, name, date, first }: { day: DayForecast; name: string; date: string; first: boolean }) {
  const { t } = useTranslation()
  const condition = weatherCondition(day.code)
  const rain = day.rainChance == null ? null : round(day.rainChance)
  return (
    <li className={first ? 'weather__day weather__day--first' : 'weather__day'}>
      <strong>{name}</strong>
      <span className="weather__day-date">{date}</span>
      <WeatherIcon condition={condition} isDay size={30} className="weather__day-icon" />
      <span className="weather__day-condition">{t(`resident.weather.condition.${condition}`)}</span>
      <span className="weather__day-temp">
        <span aria-hidden="true">{t('resident.weather.dayHighLow', { max: round(day.max), min: round(day.min) })}</span>
        <span className="visually-hidden">
          {t('resident.weather.dayHighLowLong', { max: round(day.max), min: round(day.min) })}
        </span>
      </span>
      {rain != null && (
        <>
          <span className="weather__day-rain">{t('resident.weather.dayRain', { value: rain })}</span>
          <span className="weather__rain-bar" aria-hidden="true">
            <span style={{ width: `${Math.min(Math.max(rain, 0), 100)}%` }} />
          </span>
        </>
      )}
    </li>
  )
}
