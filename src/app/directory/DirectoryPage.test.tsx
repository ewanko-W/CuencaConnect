import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { authAs, renderWithAuth } from '../../test/renderWithAuth'

afterEach(async () => {
  await i18n.changeLanguage('en')
})

describe('DirectoryPage', () => {
  it('lists exactly the four official emergency contacts, in poster order', async () => {
    renderWithAuth('/app/directory', authAs('resident'))
    const list = await screen.findByRole('list', { name: 'Emergency contacts' })
    const items = within(list).getAllByRole('listitem')
    expect(items.map((item) => within(item).getByText(/^(BFP|PNP|LDRRMO|Medicare)$/).textContent)).toEqual([
      'BFP',
      'PNP',
      'LDRRMO',
      'Medicare',
    ])
    expect(within(list).getByText('Martin Marasigan District Hospital')).toBeInTheDocument()
    // No 911 card, other offices, or other contacts.
    expect(screen.queryByText(/911/)).not.toBeInTheDocument()
    expect(screen.queryByText(/MDRRMO|MHO|MEO|MENRO/)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Other Contacts' })).not.toBeInTheDocument()
  })

  it('makes every number a one-tap call', async () => {
    renderWithAuth('/app/directory', authAs('resident'))
    await screen.findByRole('list', { name: 'Emergency contacts' })
    const calls = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('tel:'))
      .map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')])
    expect(calls).toEqual([
      ['Call BFP at (043) 740 6367', 'tel:0437406367'],
      ['Call BFP at 0998 396 0089', 'tel:09983960089'],
      ['Call PNP at (043) 342 1887', 'tel:0433421887'],
      ['Call PNP at +63 915 954 7571', 'tel:+639159547571'],
      ['Call LDRRMO at +63 917 834 2607', 'tel:+639178342607'],
      ['Call Medicare at (043) 740 1381', 'tel:0437401381'],
    ])
  })

  it('shows the roles in Filipino and keeps the names untranslated', async () => {
    await i18n.changeLanguage('fil')
    renderWithAuth('/app/directory', authAs('resident'))
    const list = await screen.findByRole('list', { name: 'Mga emergency contact' })
    expect(within(list).getByText(/Sunog/)).toBeInTheDocument()
    expect(within(list).getByText('Martin Marasigan District Hospital')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Tawagan ang PNP sa (043) 342 1887' })).toHaveAttribute('href', 'tel:0433421887')
  })
})
