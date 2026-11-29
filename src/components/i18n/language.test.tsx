import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n, { LANGUAGE_STORAGE_KEY, normalizeLanguage } from '../../i18n'
import { AuthContext, type AuthState } from '../../lib/auth/AuthContext'
import { authAs, makeProfile } from '../../test/renderWithAuth'
import { LanguageSync } from './LanguageSync'
import { LanguageToggle } from './LanguageToggle'

const updateProfileLanguage = vi.fn(async () => {})
vi.mock('../../lib/auth/api', async (original) => ({
  ...(await original<typeof import('../../lib/auth/api')>()),
  updateProfileLanguage: (...args: unknown[]) => updateProfileLanguage(...(args as [])),
}))

function renderWith(auth: AuthState, ui: React.ReactNode) {
  return render(<AuthContext.Provider value={auth}>{ui}</AuthContext.Provider>)
}

beforeEach(() => updateProfileLanguage.mockClear())

describe('normalizeLanguage', () => {
  it('maps Tagalog and Filipino codes to fil and everything else to en', () => {
    expect(normalizeLanguage('tl')).toBe('fil')
    expect(normalizeLanguage('fil-PH')).toBe('fil')
    expect(normalizeLanguage('tl-PH')).toBe('fil')
    expect(normalizeLanguage('en-US')).toBe('en')
    expect(normalizeLanguage('ja')).toBe('en')
    expect(normalizeLanguage(undefined)).toBe('en')
  })
})

describe('LanguageToggle', () => {
  it('marks the active language and switches the whole UI', async () => {
    renderWith(authAs(null), <LanguageToggle />)
    const en = screen.getByRole('button', { name: /^EN/ })
    const fil = screen.getByRole('button', { name: /^FIL/ })
    expect(en).toHaveAttribute('aria-pressed', 'true')
    expect(fil).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(fil)
    expect(i18n.language).toBe('fil')
    expect(document.documentElement.lang).toBe('fil')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('fil')
    expect(screen.getByRole('button', { name: /^FIL/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('group', { name: 'Wika' })).toBeInTheDocument()
  })

  it('does not touch the database when signed out', async () => {
    renderWith(authAs(null), <LanguageToggle />)
    await userEvent.click(screen.getByRole('button', { name: /^FIL/ }))
    expect(updateProfileLanguage).not.toHaveBeenCalled()
  })

  it('saves the choice to profiles.language when signed in', async () => {
    const auth = authAs('resident')
    renderWith(auth, <LanguageToggle />)
    await userEvent.click(screen.getByRole('button', { name: /^FIL/ }))
    expect(updateProfileLanguage).toHaveBeenCalledWith('user-resident', 'fil')
    expect(auth.refreshProfile).toHaveBeenCalled()
  })
})

describe('LanguageSync', () => {
  it("applies the signed-in user's saved language", async () => {
    const auth = authAs('resident', { profile: makeProfile('resident', { language: 'fil' }) })
    await act(async () => {
      renderWith(auth, <LanguageSync />)
    })
    expect(i18n.language).toBe('fil')
  })

  it('leaves the browser choice alone when signed out', async () => {
    await act(async () => {
      renderWith(authAs(null), <LanguageSync />)
    })
    expect(i18n.language).toBe('en')
  })
})
