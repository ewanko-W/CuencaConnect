import { describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { translateServerError } from './serverErrors'

describe('translateServerError', () => {
  it('explains a missing table or function (database not updated) in the user language', async () => {
    const table = "Could not find the table 'public.announcements' in the schema cache"
    const fn = 'Could not find the function public.search_services(p_office_id, p_query) in the schema cache'
    expect(translateServerError(table)).toBe(
      'This feature is not available yet. The database needs the latest update; please tell the administrator.',
    )
    expect(translateServerError(fn)).toBe(translateServerError(table))
    await i18n.changeLanguage('fil')
    expect(translateServerError(table)).toMatch(/^Hindi pa magagamit/)
  })

  it('explains the barangay rule for Confirm and Dispute in both languages', async () => {
    const message = 'You can confirm or dispute only reports in your barangay or the barangays you follow.'
    await i18n.changeLanguage('en')
    expect(translateServerError(message)).toBe(message)
    await i18n.changeLanguage('fil')
    expect(translateServerError(message)).toBe(
      'Puwede ka lang kumpirmahin o kuwestiyunin ang mga ulat sa iyong barangay o sa mga barangay na sinusundan mo.',
    )
    await i18n.changeLanguage('en')
  })

  it('keeps unknown messages as received', () => {
    expect(translateServerError('Something unexpected')).toBe('Something unexpected')
  })
})
