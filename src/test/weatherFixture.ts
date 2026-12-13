// Test fixture: an Open-Meteo forecast response, as documented.
/** An Open-Meteo response as documented (latitude/longitude included). */
export function sampleResponse(overrides: { wind?: number; rain?: number; code?: number; start?: string } = {}) {
  const start = overrides.start ?? '2026-12-05'
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${start}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + i)
    return d.toISOString().slice(0, 10)
  })
  return {
    latitude: 13.91,
    longitude: 121.05,
    timezone: 'Asia/Manila',
    current: {
      time: `${start}T14:00`,
      temperature_2m: 30.6,
      apparent_temperature: 35.2,
      relative_humidity_2m: 74,
      weather_code: overrides.code ?? 2,
      wind_speed_10m: overrides.wind ?? 12.4,
      is_day: 1,
    },
    daily: {
      time: dates,
      weather_code: [2, 61, 80, 3, 95, 1, 0],
      temperature_2m_max: [32.1, 31, 30.4, 31.8, 29.9, 32.4, 33],
      temperature_2m_min: [24.8, 24.5, 24, 25.2, 24.1, 24.6, 25.1],
      precipitation_probability_max: [overrides.rain ?? 40, 65, 80, 20, null, 15, 5],
    },
  }
}
