import { describe, expect, it } from 'vitest'
import en from '../i18n/locales/en.json'
import fil from '../i18n/locales/fil.json'
import { titleCase } from '../i18n/titleCase'
import { collectTitleKeys, titleEntries } from './titleKeys'

/**
 * CLAUDE.md: headings, navigation labels, and button labels use Title Case
 * (APA 7) in English and Filipino. This finds every such label in the
 * source and checks its text in both languages.
 */
const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx', '!../test/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const found = collectTitleKeys(sources)

describe('Title Case for headings, navigation, and buttons', () => {
  it('finds the titles in the source', () => {
    expect(found.keys.has('resident.home.participation.title')).toBe(true) // heading
    expect(found.keys.has('resident.nav.myReports')).toBe(true) // bottom navigation
    expect(found.keys.has('resident.home.reportIncident')).toBe(true) // quick-action link
    expect(found.keys.has('admin.polls.save')).toBe(true) // button
    expect(found.prefixes.has('resident.gate.title.')).toBe(true) // template key
    expect(found.keys.has('resident.weather.unavailable')).toBe(false) // a message, not a title
  })

  it.each([
    ['en', en],
    ['fil', fil],
  ] as const)('every title in %s is in Title Case', (lang, messages) => {
    const wrong = [...titleEntries(messages, found)]
      .filter(([, value]) => titleCase(value, lang) !== value)
      .map(([key, value]) => `${key}: "${value}" should be "${titleCase(value, lang)}"`)
    expect(wrong).toEqual([])
  })
})
