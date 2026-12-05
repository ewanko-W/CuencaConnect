import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import i18n, { LANGUAGE_STORAGE_KEY } from '../i18n'
import { CACHE_KEY as WEATHER_CACHE_KEY, PLACE_KEY as WEATHER_PLACE_KEY } from '../lib/weather/weather'

// Tests run in English unless a test switches the language.
beforeEach(async () => {
  localStorage.removeItem(LANGUAGE_STORAGE_KEY)
  // No test reaches a real API: fetch fails unless a test supplies data
  // (e.g., the weather card on Home falls back to its friendly message).
  localStorage.removeItem(WEATHER_CACHE_KEY)
  localStorage.removeItem(WEATHER_PLACE_KEY)
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
