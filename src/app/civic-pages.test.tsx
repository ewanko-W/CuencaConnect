import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import * as announcements from '../lib/civic/announcements'
import * as services from '../lib/civic/services'
import type { Announcement, ServiceDetail } from '../lib/civic/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

function post(overrides: Partial<Announcement>): Announcement {
  return {
    id: 'a1',
    title: 'Clean-up day',
    body: 'Join us at the plaza.',
    category: 'event',
    image_path: null,
    event_date: null,
    target_barangay_ids: [],
    is_pinned: false,
    status: 'published',
    published_at: '2026-12-03T00:00:00Z',
    created_at: '2026-12-03T00:00:00Z',
    updated_at: '2026-12-03T00:00:00Z',
    ...overrides,
  }
}

const FEED = [
  post({ id: 'p1', title: 'Water interruption', category: 'advisory', is_pinned: true, published_at: '2026-11-01T00:00:00Z' }),
  post({ id: 'p2', title: 'Clean-up day', category: 'event' }),
  post({ id: 'p3', title: 'Waste ordinance', category: 'ordinance', target_barangay_ids: [6] }),
]

const OFFICE = {
  id: 2,
  code: 'BFP',
  name: 'Bureau of Fire Protection - Cuenca',
  hotline: '(043) 000-0002',
  contact_info: null,
  office_hours: 'Monday to Friday, 8:00 AM to 5:00 PM',
  contact_numbers: ['(043) 000-0002', '0900 000 0002'],
}

const SERVICE: ServiceDetail = {
  id: 's1',
  office_id: 2,
  name: 'Fire drill and lecture',
  description: 'A fire drill for a school or office.',
  who_may_avail: 'Schools and offices',
  fee_amount: 0,
  fee_note: null,
  processing_time: '5 working days',
  is_published: true,
  sort_order: 1,
  office: OFFICE,
  requirements: [{ requirement: 'Request letter', where_to_secure: 'Applicant' }],
  steps: [
    { client_step: 'Submit the request letter', office_action: 'Schedule the drill', step_fee: null, duration: '15 minutes', responsible_unit: 'Community Relations Section' },
  ],
}

vi.mock('../lib/civic/announcements', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/announcements')>()
  return { ...actual, fetchFeed: vi.fn(async () => FEED), fetchAnnouncement: vi.fn(async () => FEED[2]) }
})
vi.mock('../lib/civic/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/services')>()
  return {
    ...actual,
    fetchCharterOffices: vi.fn(async () => [OFFICE]),
    searchServices: vi.fn(async () => [
      {
        id: 's1',
        office_id: 2,
        office_code: 'BFP',
        office_name: OFFICE.name,
        name: 'Fire drill and lecture',
        description: 'A fire drill.',
        fee_amount: 0,
        fee_note: null,
        processing_time: '5 working days',
      },
    ]),
    fetchService: vi.fn(async () => SERVICE),
  }
})
vi.mock('../lib/directory/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/directory/api')>()
  return { ...actual, fetchOffices: vi.fn(async () => [OFFICE]) }
})
vi.mock('../lib/civic/participation', () => ({
  fetchMyParticipation: vi.fn(async () => ({ reports_sent: 3, confirmations_given: 5, polls_answered: 2, suggestions_sent: 1 })),
}))

describe('resident Home: community links and news feed', () => {
  it('shows the community links and the news feed with pinned posts first', async () => {
    renderWithAuth('/app', authAs('resident'))
    const links = await screen.findByRole('navigation', { name: 'Community features' })
    expect(within(links).getByRole('link', { name: 'News and Announcements' })).toHaveAttribute('href', '/app/news')
    expect(within(links).getByRole('link', { name: "Citizen's Charter" })).toHaveAttribute('href', '/app/services')
    expect(within(links).getByRole('link', { name: 'Projects' })).toHaveAttribute('href', '/app/projects')
    expect(within(links).getByRole('link', { name: 'Polls' })).toHaveAttribute('href', '/app/polls')
    expect(within(links).getByRole('link', { name: 'Suggestion Box' })).toHaveAttribute('href', '/app/suggestions')
    const feed = await screen.findByRole('list', { name: 'Announcements' })
    const titles = within(feed).getAllByRole('link').map((l) => l.querySelector('strong')?.textContent)
    expect(titles).toEqual(['Water interruption', 'Clean-up day', 'Waste ordinance'])
    expect(within(feed).getAllByText('Pinned')).toHaveLength(1)
  })

  it('shows the resident their own participation counts', async () => {
    renderWithAuth('/app', authAs('resident'))
    const card = await screen.findByRole('region', { name: 'My Participation' })
    await within(card).findByText('3')
    const pairs = within(card)
      .getAllByRole('term')
      .map((term) => `${term.textContent}: ${term.nextElementSibling?.textContent}`)
    expect(pairs).toEqual(['Reports sent: 3', 'Confirmations given: 5', 'Polls answered: 2', 'Suggestions sent: 1'])
  })

  it('shows the weather card with the greeting first, then the two report cards, with a friendly message when the weather cannot load', async () => {
    renderWithAuth('/app', authAs('resident'))
    const card = await screen.findByRole('region', { name: 'Weather in Cuenca' })
    expect(await within(card).findByText(/The weather is not available right now/)).toBeInTheDocument()
    // The greeting (h1) is on the weather card's photo; the report cards come directly after the card.
    const greeting = screen.getByRole('heading', { level: 1 })
    const weatherBlock = card.closest('.weather')?.parentElement
    expect(weatherBlock).toContainElement(greeting)
    const home = weatherBlock?.parentElement
    expect(home?.firstElementChild).toBe(weatherBlock)
    const choices = screen.getByRole('region', { name: 'Send a Report' })
    expect(weatherBlock?.nextElementSibling).toBe(choices)
    expect(within(choices).getAllByRole('link').map((l) => [l.querySelector('.report-choice__title')?.textContent, l.getAttribute('href')])).toEqual([
      ['Report an Emergency', '/app/report/emergency'],
      ['Report a Community Issue', '/app/report/issue'],
    ])
    const links = screen.getByRole('navigation', { name: 'Community features' })
    expect(card.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: /View PAGASA advisories/ })).toBeInTheDocument()
  })

  it('filters the feed by category', async () => {
    renderWithAuth('/app', authAs('resident'))
    await screen.findByRole('list', { name: 'Announcements' })
    await userEvent.click(screen.getByRole('button', { name: 'Ordinance' }))
    expect(screen.getByRole('button', { name: 'Ordinance' })).toHaveAttribute('aria-pressed', 'true')
    const feed = screen.getByRole('list', { name: 'Announcements' })
    expect(within(feed).getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'See all news' })).toHaveAttribute('href', '/app/news?category=ordinance')
  })

  it('explains a database that lacks the news table, with Try again', async () => {
    vi.mocked(announcements.fetchFeed).mockRejectedValueOnce(
      new Error("Could not find the table 'public.announcements' in the schema cache"),
    )
    renderWithAuth('/app', authAs('resident'))
    expect(await screen.findByRole('alert')).toHaveTextContent('This feature is not available yet.')
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(await screen.findByRole('list', { name: 'Announcements' })).toBeInTheDocument()
  })
})

describe('news pages', () => {
  it('unverified residents can read the news (public information)', async () => {
    renderWithAuth('/app/news?category=event', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'News and Announcements', level: 1 })).toBeInTheDocument()
    const feed = await screen.findByRole('list', { name: 'Announcements' })
    expect(within(feed).getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Event' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows a post with its audience', async () => {
    renderWithAuth('/app/news/p3', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Waste ordinance' })).toBeInTheDocument()
    expect(screen.getByText(/For your barangay/)).toBeInTheDocument()
  })
})

describe("Citizen's Charter", () => {
  it('searches services and links to each one', async () => {
    renderWithAuth('/app/services?office=2', authAs('resident'))
    const results = await screen.findByRole('list', { name: 'Services' })
    expect(within(results).getByRole('link', { name: /Fire drill and lecture/ })).toHaveAttribute('href', '/app/services/s1')
    expect(within(results).getByText(/Free/)).toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search services' }), 'drill')
    await waitFor(() => expect(services.searchServices).toHaveBeenLastCalledWith('drill', 2))
  })

  it('shows requirements, steps, the fee, and one-tap contact numbers', async () => {
    renderWithAuth('/app/services/s1', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Fire drill and lecture', level: 1 })).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Requirements checklist' })).getByText('Request letter')).toBeInTheDocument()
    expect(screen.getByText('Where to get it: Applicant')).toBeInTheDocument()
    expect(screen.getByText('Submit the request letter')).toBeInTheDocument()
    expect(screen.getByText('In charge: Community Relations Section')).toBeInTheDocument()
    expect(screen.getByText('Free')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call 0900 000 0002' })).toHaveAttribute('href', 'tel:09000000002')
    expect(screen.getByText('Monday to Friday, 8:00 AM to 5:00 PM')).toBeInTheDocument()
  })

  it('the directory links each office to its services', async () => {
    renderWithAuth('/app/directory', authAs('resident'))
    expect(await screen.findByRole('link', { name: `Services of ${OFFICE.name}` })).toHaveAttribute('href', '/app/services?office=2')
    expect(screen.getByText(`Hours: ${OFFICE.office_hours}`)).toBeInTheDocument()
  })
})
