import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { authAs, makeProfile, renderWithAuth } from './renderWithAuth'

// Leaflet does not run in jsdom.
vi.mock('../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../components/admin/ReportsMap', () => ({ ReportsMap: () => null }))

const resident = () => authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })

/** Returns the accessible names of links marked as the current page. */
function currentLinks(nav: HTMLElement): string[] {
  return within(nav)
    .getAllByRole('link')
    .filter((link) => link.getAttribute('aria-current') === 'page')
    .map((link) => link.getAttribute('aria-label') ?? link.textContent ?? '')
}

describe('resident bottom navigation highlights exactly one current page', () => {
  it.each([
    ['/app', 'Home'],
    ['/app/report/emergency', 'Report'],
    ['/app/report/issue', 'Report'],
    ['/app/report', 'Home'], // redirects to Home, where both report cards are
    ['/app/reports', 'My Reports'],
    ['/app/reports/some-report-id', 'My Reports'],
    ['/app/map', 'Map'],
    ['/app/alerts', 'Alerts'],
    ['/app/news', 'Home'],
    ['/app/news/some-post-id', 'Home'],
    ['/app/services', 'Home'],
    ['/app/services/some-service-id', 'Home'],
    ['/app/projects', 'Home'],
    ['/app/projects/some-project-id', 'Home'],
    ['/app/polls', 'Home'],
    ['/app/polls/some-poll-id', 'Home'],
    ['/app/suggestions', 'Home'],
  ])('%s highlights %s', async (path, label) => {
    renderWithAuth(path, resident())
    const nav = await screen.findByRole('navigation', { name: 'Resident navigation' })
    expect(currentLinks(nav)).toEqual([label])
    const active = within(nav).getByRole('link', { current: 'page' })
    expect(active).toHaveClass('active')
  })

  it.each([
    ['/app/directory', 'Hotlines and Offices'],
    ['/app/profile', 'Profile'],
  ])('%s highlights the %s top-bar link and no bottom tab', async (path, label) => {
    renderWithAuth(path, resident())
    const quickLinks = await screen.findByRole('navigation', { name: 'Quick links' })
    expect(currentLinks(quickLinks)).toEqual([label])
    expect(currentLinks(screen.getByRole('navigation', { name: 'Resident navigation' }))).toEqual([])
  })
})

describe('admin sidebar highlights the current page', () => {
  it.each([
    ['/admin/command', 'Command Center'],
    ['/admin/command/some-report-id', 'Command Center'],
    ['/admin/alerts', 'Alerts'],
    ['/admin/keywords', 'Keywords'],
    ['/admin/announcements', 'News'],
    ['/admin/services', "Citizen's Charter"],
    ['/admin/projects', 'Projects'],
    ['/admin/projects/new', 'Projects'],
    ['/admin/polls', 'Polls'],
    ['/admin/polls/new', 'Polls'],
    ['/admin/suggestions', 'Suggestions'],
    ['/admin/directory', 'Directory'],
    ['/admin/verifications', 'Verifications'],
    ['/admin/verifications/id-types', 'Verifications'],
    ['/admin/verifications/some-verification-id', 'Verifications'],
    ['/admin/audit', 'Audit Log'],
  ])('%s highlights %s', async (path, label) => {
    renderWithAuth(path, authAs('admin'))
    const nav = await screen.findByRole('navigation', { name: 'Admin navigation' })
    expect(currentLinks(nav)).toEqual([label])
  })
})

describe('office sidebar highlights the current page', () => {
  it('/office highlights Inbox', async () => {
    renderWithAuth('/office', authAs('office_staff'))
    const nav = await screen.findByRole('navigation', { name: 'Office navigation' })
    expect(currentLinks(nav)).toEqual(['Inbox'])
  })
})

describe('navigation in Filipino', () => {
  it('labels the resident and admin navigation in Filipino and keeps the active state', async () => {
    const { default: i18n } = await import('../i18n')
    await i18n.changeLanguage('fil')
    const { unmount } = renderWithAuth('/app/reports', resident())
    const nav = await screen.findByRole('navigation', { name: 'Nabigasyon ng residente' })
    expect(currentLinks(nav)).toEqual(['Aking mga Ulat'])
    unmount()

    renderWithAuth('/admin/alerts', authAs('admin'))
    const adminNav = await screen.findByRole('navigation', { name: 'Nabigasyon ng admin' })
    expect(currentLinks(adminNav)).toEqual(['Mga Alerto'])
  })
})
