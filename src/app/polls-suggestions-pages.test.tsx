import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as pollsApi from '../lib/civic/polls'
import * as suggestionsApi from '../lib/civic/suggestions'
import type { PollDetail, PollResult, Suggestion } from '../lib/civic/types'
import { authAs, makeProfile, renderWithAuth } from '../test/renderWithAuth'

const DAY = 24 * 60 * 60 * 1000
const iso = (offset: number) => new Date(Date.now() + offset).toISOString()

const OPEN: PollDetail = {
  id: 'open1',
  question: 'Which day works best for the clean-up drive?',
  description: 'A town-wide clean-up next month.',
  target_barangay_ids: [],
  opens_at: iso(-DAY),
  closes_at: iso(7 * DAY),
  is_published: true,
  created_at: iso(-DAY),
  updated_at: iso(-DAY),
  phase: 'open',
  option_count: 2,
  my_option_id: null,
  vote_count: null,
  options: [
    { id: 'o1', position: 1, label: 'Saturday' },
    { id: 'o2', position: 2, label: 'Sunday' },
  ],
}
const CLOSED: PollDetail = { ...OPEN, id: 'closed1', question: 'What time for the health caravan?', opens_at: iso(-30 * DAY), closes_at: iso(-2 * DAY), phase: 'closed' }
const VOTED: PollDetail = { ...OPEN, id: 'voted1', question: 'Where should the waiting shed go?', my_option_id: 'o1' }
const results = (votes: number[]): PollResult[] =>
  OPEN.options.map((o, i) => ({ option_id: o.id, position: o.position, label: o.label, votes: votes[i], total: votes.reduce((a, b) => a + b, 0) }))

vi.mock('../lib/civic/polls', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/polls')>()
  return { ...actual, fetchPolls: vi.fn(), fetchPoll: vi.fn(), vote: vi.fn(async () => {}), fetchResults: vi.fn() }
})

const ANSWERED: Suggestion = {
  id: 's1',
  category: 'infrastructure',
  message: 'Please add a waiting shed near the market.',
  status: 'answered',
  reply: 'It is included in next year’s plan.',
  replied_at: iso(-DAY),
  created_at: iso(-3 * DAY),
}
vi.mock('../lib/civic/suggestions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/suggestions')>()
  return { ...actual, fetchMySuggestions: vi.fn(async () => [ANSWERED]), sendSuggestion: vi.fn(async () => {}) }
})

const verified = () => authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })

beforeEach(() => {
  vi.mocked(pollsApi.fetchPolls).mockResolvedValue([OPEN, VOTED, CLOSED])
  vi.mocked(pollsApi.fetchPoll).mockImplementation(async (id) => [OPEN, VOTED, CLOSED].find((p) => p.id === id) ?? null)
  vi.mocked(pollsApi.fetchResults).mockResolvedValue(results([3, 1]))
  vi.mocked(pollsApi.vote).mockReset().mockResolvedValue(undefined)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('resident polls', () => {
  it('lists polls with their phase and whether the resident voted', async () => {
    renderWithAuth('/app/polls', authAs('resident'))
    const list = await screen.findByRole('list', { name: 'Polls' })
    const links = within(list).getAllByRole('link')
    expect(links).toHaveLength(3)
    expect(links[0]).toHaveAttribute('href', '/app/polls/open1')
    expect(within(links[1]).getByText('You voted')).toBeInTheDocument()
    expect(within(links[2]).getByText('Closed')).toBeInTheDocument()
  })

  it('hides results until the resident votes, then shows them', async () => {
    vi.mocked(pollsApi.fetchPoll).mockResolvedValueOnce(OPEN).mockResolvedValue({ ...OPEN, my_option_id: 'o2' })
    vi.mocked(pollsApi.fetchResults).mockResolvedValue(results([0, 1]))
    renderWithAuth('/app/polls/open1', verified())
    expect(await screen.findByText('Results appear after you vote or when the poll closes.')).toBeInTheDocument()
    expect(pollsApi.fetchResults).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Submit vote' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose an answer first.')
    await userEvent.click(within(screen.getByRole('group', { name: 'Choose one answer' })).getByRole('radio', { name: 'Sunday' }))
    await userEvent.click(screen.getByRole('button', { name: 'Submit vote' }))
    expect(window.confirm).toHaveBeenCalledWith('Submit your vote for "Sunday"? You cannot change it later.')
    await waitFor(() => expect(pollsApi.vote).toHaveBeenCalledWith('open1', 'o2'))
    expect(await screen.findByText('Your vote was recorded.')).toBeInTheDocument()
    const shown = await screen.findByRole('list', { name: 'Results by answer' })
    expect(within(shown).getByText('Your choice')).toBeInTheDocument()
    expect(within(shown).getByText('1 vote (100%)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Submit vote' })).not.toBeInTheDocument()
  })

  it('explains a refused vote in plain words', async () => {
    vi.mocked(pollsApi.vote).mockRejectedValue(new Error('duplicate key value violates unique constraint "poll_votes_pkey"'))
    renderWithAuth('/app/polls/open1', verified())
    await userEvent.click(await screen.findByRole('radio', { name: 'Saturday' }))
    await userEvent.click(screen.getByRole('button', { name: 'Submit vote' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You already voted on this poll. A vote cannot be changed.')
  })

  it('shows the verification notice instead of the vote form to unverified residents', async () => {
    renderWithAuth('/app/polls/open1', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Voting requires a verified account' })).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('shows the final results of a closed poll without a vote', async () => {
    renderWithAuth('/app/polls/closed1', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Final results' })).toBeInTheDocument()
    expect(await screen.findByText('3 votes (75%)')).toBeInTheDocument()
    expect(screen.getByText('4 votes in total')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})

describe('Suggestion Box', () => {
  it('validates, sends a suggestion, and shows replies in the history', async () => {
    renderWithAuth('/app/suggestions', verified())
    expect(screen.getByText(/For emergencies, call 911/)).toBeInTheDocument()
    const history = await screen.findByRole('list', { name: 'My suggestions' })
    expect(within(history).getByText('It is included in next year’s plan.')).toBeInTheDocument()
    expect(within(history).getByText('Answered')).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Your suggestion'), 'Please add more streetlights near the school.')
    await userEvent.click(screen.getByRole('button', { name: 'Send suggestion' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a topic.')
    await userEvent.selectOptions(screen.getByLabelText('Topic'), 'peace_order')
    await userEvent.click(screen.getByRole('button', { name: 'Send suggestion' }))
    await waitFor(() =>
      expect(suggestionsApi.sendSuggestion).toHaveBeenCalledWith('peace_order', 'Please add more streetlights near the school.'),
    )
    expect(await screen.findByText('Your suggestion was sent. You will see the reply here.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your suggestion')).toHaveValue('')
    expect(suggestionsApi.fetchMySuggestions).toHaveBeenCalledTimes(2)
  })

  it('asks unverified residents to verify before sending', async () => {
    renderWithAuth('/app/suggestions', authAs('resident'))
    expect(await screen.findByRole('heading', { name: 'Sending suggestions requires a verified account' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send suggestion' })).not.toBeInTheDocument()
  })
})
