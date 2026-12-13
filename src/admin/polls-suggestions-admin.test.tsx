import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as pollsApi from '../lib/civic/polls'
import * as suggestionsApi from '../lib/civic/suggestions'
import type { PollDetail, Suggestion } from '../lib/civic/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

const DAY = 24 * 60 * 60 * 1000
const iso = (offset: number) => new Date(Date.now() + offset).toISOString()

vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, fetchBarangays: vi.fn(async () => [{ id: 6, name: 'Dita' }, { id: 9, name: 'Ibabao' }]) }
})

const POLL: PollDetail = {
  id: 'p1',
  question: 'Which day works best for the clean-up drive?',
  description: null,
  target_barangay_ids: [],
  opens_at: iso(-DAY),
  closes_at: iso(7 * DAY),
  is_published: true,
  created_at: iso(-DAY),
  updated_at: iso(-DAY),
  phase: 'open',
  option_count: 2,
  my_option_id: null,
  vote_count: 0,
  options: [
    { id: 'o1', position: 1, label: 'Saturday' },
    { id: 'o2', position: 2, label: 'Sunday' },
  ],
}

vi.mock('../lib/civic/polls', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/polls')>()
  return {
    ...actual,
    fetchPolls: vi.fn(),
    fetchPoll: vi.fn(),
    fetchResults: vi.fn(),
    fetchResultsByBarangay: vi.fn(),
    savePoll: vi.fn(async () => 'p-new'),
    closePollNow: vi.fn(async () => {}),
    deletePoll: vi.fn(async () => {}),
  }
})

const INBOX: Suggestion[] = [
  { id: 's1', category: 'infrastructure', message: 'Please add a waiting shed near the market.', status: 'received', reply: null, replied_at: null, created_at: iso(-DAY), barangay: { name: 'Dita' } },
  { id: 's2', category: 'app_feedback', message: 'Please add a dark mode to the app.', status: 'answered', reply: 'Noted.', replied_at: iso(-DAY), created_at: iso(-2 * DAY), barangay: { name: 'Ibabao' } },
]
vi.mock('../lib/civic/suggestions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/suggestions')>()
  return { ...actual, fetchAllSuggestions: vi.fn(async () => INBOX), replyToSuggestion: vi.fn(async () => {}) }
})

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.mocked(pollsApi.fetchPolls).mockResolvedValue([POLL, { ...POLL, id: 'p2', question: 'Draft question for later', is_published: false }])
  vi.mocked(pollsApi.fetchPoll).mockResolvedValue(POLL)
  vi.mocked(pollsApi.fetchResults).mockResolvedValue([
    { option_id: 'o1', position: 1, label: 'Saturday', votes: 0, total: 0 },
    { option_id: 'o2', position: 2, label: 'Sunday', votes: 0, total: 0 },
  ])
  vi.mocked(pollsApi.fetchResultsByBarangay).mockResolvedValue([])
})

describe('admin polls', () => {
  it('lists polls with a publication filter', async () => {
    renderWithAuth('/admin/polls', authAs('admin'))
    const list = await screen.findByRole('list', { name: 'Polls' })
    await within(list).findByText('Draft question for later')
    await userEvent.click(within(screen.getByRole('group', { name: 'Filter by publication' })).getByRole('button', { name: 'Draft' }))
    expect(within(list).queryByText(POLL.question)).not.toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Open the poll: Draft question for later' })).toHaveAttribute('href', '/admin/polls/p2')
  })

  it('needs 2 to 6 answers, then saves the poll in one step', async () => {
    const { router } = renderWithAuth('/admin/polls/new', authAs('admin'))
    await userEvent.type(await screen.findByLabelText('Question'), 'Which day for the clean-up?')
    await userEvent.type(screen.getByLabelText('Answer 1'), 'Saturday')
    await userEvent.click(screen.getByRole('button', { name: 'Remove Answer 2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Poll' }))
    expect(screen.getByRole('alert')).toHaveTextContent('A poll needs 2 to 6 answers.')
    const add = screen.getByRole('button', { name: 'Add an Answer' })
    for (let i = 0; i < 5; i++) await userEvent.click(add)
    expect(add).toBeDisabled()
    expect(screen.getAllByLabelText(/^Answer \d$/)).toHaveLength(6)
    for (const n of [6, 5, 4, 3]) await userEvent.click(screen.getByRole('button', { name: `Remove Answer ${n}` }))
    await userEvent.type(screen.getByLabelText('Answer 2'), 'Sunday')
    await userEvent.click(screen.getByRole('button', { name: 'Move Answer 2 up' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save Poll' }))
    await waitFor(() =>
      expect(pollsApi.savePoll).toHaveBeenCalledWith(
        expect.objectContaining({ question: 'Which day for the clean-up?', options: ['Sunday', 'Saturday'], allBarangays: true }),
        null,
      ),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/polls/p-new'))
    expect(await screen.findByText('The poll was saved.')).toBeInTheDocument()
  })

  it('locks a poll with votes, closes it early, and shows totals per barangay', async () => {
    vi.mocked(pollsApi.fetchPoll).mockResolvedValue({ ...POLL, vote_count: 5 })
    vi.mocked(pollsApi.fetchResults).mockResolvedValue([
      { option_id: 'o1', position: 1, label: 'Saturday', votes: 4, total: 5 },
      { option_id: 'o2', position: 2, label: 'Sunday', votes: 1, total: 5 },
    ])
    vi.mocked(pollsApi.fetchResultsByBarangay).mockResolvedValue([
      { barangay_id: 6, barangay_name: 'Dita', option_id: 'o1', votes: 3 },
      { barangay_id: 6, barangay_name: 'Dita', option_id: 'o2', votes: 1 },
      { barangay_id: null, barangay_name: null, option_id: 'o1', votes: 1 },
    ])
    renderWithAuth('/admin/polls/p1', authAs('admin'))
    expect(await screen.findByRole('heading', { name: 'This Poll Has Votes' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save Poll' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Poll' })).not.toBeInTheDocument()

    const table = await screen.findByRole('table', { name: 'Votes by barangay' })
    const dita = within(table).getByRole('row', { name: /Dita/ })
    expect(within(dita).getAllByRole('cell').map((c) => c.textContent)).toEqual(['3', '1', '4'])
    expect(within(table).getByRole('rowheader', { name: 'Other barangays (fewer than 3 votes each)' })).toBeInTheDocument()
    expect(screen.getByText('4 votes (80%)')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Close the Poll Now' }))
    await waitFor(() => expect(pollsApi.closePollNow).toHaveBeenCalledWith('p1'))
  })
})

describe('admin suggestions inbox', () => {
  it('filters, requires a reply to answer, and saves the reply', async () => {
    renderWithAuth('/admin/suggestions', authAs('admin'))
    const list = await screen.findByRole('list', { name: 'Suggestions' })
    const item = (await within(list).findByText(INBOX[0].message)).closest('li')!
    expect(within(item).getByText(/From Dita/)).toBeInTheDocument()
    await userEvent.selectOptions(within(item).getByLabelText('Status'), 'answered')
    await userEvent.click(within(item).getByRole('button', { name: 'Save' }))
    expect(within(item).getByRole('alert')).toHaveTextContent('Write a reply before marking the suggestion as answered.')
    await userEvent.type(within(item).getByLabelText('Reply to the resident'), 'It is in next year’s plan.')
    await userEvent.click(within(item).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(suggestionsApi.replyToSuggestion).toHaveBeenCalledWith('s1', 'answered', 'It is in next year’s plan.'))

    await userEvent.selectOptions(screen.getAllByLabelText('Topic')[0], 'app_feedback')
    expect(within(list).queryByText(INBOX[0].message)).not.toBeInTheDocument()
    expect(within(list).getByText(INBOX[1].message)).toBeInTheDocument()
  })
})
