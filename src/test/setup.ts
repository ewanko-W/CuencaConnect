import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import i18n, { LANGUAGE_STORAGE_KEY } from '../i18n'

// Tests run in English unless a test switches the language.
beforeEach(async () => {
  localStorage.removeItem(LANGUAGE_STORAGE_KEY)
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
})
