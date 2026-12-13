import { describe, expect, it } from 'vitest'
import { canSeeResults, emptyPoll, percentages, pollArgs, pollPhase, sortPolls, validatePoll } from './polls'
import type { PollInput } from './types'

const NOW = new Date('2026-12-05T04:00:00Z')
const poll = (opens: string, closes: string, mine: string | null = null) => ({ opens_at: opens, closes_at: closes, my_option_id: mine })

describe('poll phases and result visibility', () => {
  it('is upcoming before it opens, open until it closes, then closed', () => {
    expect(pollPhase(poll('2026-12-06T00:00:00Z', '2026-12-10T00:00:00Z'), NOW)).toBe('upcoming')
    expect(pollPhase(poll('2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z'), NOW)).toBe('open')
    expect(pollPhase(poll('2026-12-01T00:00:00Z', '2026-12-05T04:00:00Z'), NOW)).toBe('closed')
  })

  it('shows results to admins, after voting, or once the poll closes', () => {
    const open = poll('2026-12-01T00:00:00Z', '2026-12-10T00:00:00Z')
    expect(canSeeResults(open, false, NOW)).toBe(false)
    expect(canSeeResults({ ...open, my_option_id: 'o1' }, false, NOW)).toBe(true)
    expect(canSeeResults(open, true, NOW)).toBe(true)
    expect(canSeeResults(poll('2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z'), false, NOW)).toBe(true)
  })

  it('lists open polls first (closing soonest), then upcoming, then closed (latest first)', () => {
    const items = [
      { id: 'closed-old', ...poll('2026-10-01T00:00:00Z', '2026-10-10T00:00:00Z') },
      { id: 'upcoming', ...poll('2026-12-08T00:00:00Z', '2026-12-20T00:00:00Z') },
      { id: 'open-late', ...poll('2026-12-01T00:00:00Z', '2026-12-30T00:00:00Z') },
      { id: 'closed-new', ...poll('2026-11-01T00:00:00Z', '2026-11-30T00:00:00Z') },
      { id: 'open-soon', ...poll('2026-12-01T00:00:00Z', '2026-12-07T00:00:00Z') },
    ]
    expect(sortPolls(items, NOW).map((p) => p.id)).toEqual(['open-soon', 'open-late', 'upcoming', 'closed-new', 'closed-old'])
  })
})

describe('percentages', () => {
  it('adds up to 100 with whole numbers', () => {
    expect(percentages([1, 1, 1])).toEqual([34, 33, 33])
    expect(percentages([3, 1, 0])).toEqual([75, 25, 0])
    expect(percentages([2, 1])).toEqual([67, 33])
    const shares = percentages([7, 5, 3, 2, 1, 1])
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('is all zeros when nobody has voted', () => {
    expect(percentages([0, 0])).toEqual([0, 0])
  })
})

describe('poll form', () => {
  const valid: PollInput = { ...emptyPoll(NOW), question: 'Which day for the clean-up?', options: ['Saturday', 'Sunday'] }

  it('accepts 2 to 6 different answers and builds the save_poll arguments', () => {
    expect(validatePoll(valid)).toBeNull()
    expect(validatePoll({ ...valid, options: ['A', 'B', 'C', 'D', 'E', 'F'] })).toBeNull()
    expect(pollArgs({ ...valid, allBarangays: false, targetBarangayIds: [9, 6], options: [' Saturday ', 'Sunday'] }, null)).toMatchObject({
      p_id: null,
      p_targets: [6, 9],
      p_options: ['Saturday', 'Sunday'],
      p_description: null,
      p_published: false,
    })
  })

  it('opens now and closes in a week by default, in Philippine time', () => {
    expect(emptyPoll(NOW)).toMatchObject({ opensAt: '2026-12-05T12:00', closesAt: '2026-12-12T12:00', options: ['', ''] })
  })

  it('rejects too few, too many, empty, or repeated answers', () => {
    expect(validatePoll({ ...valid, options: ['Only one'] })).toBe('A poll needs 2 to 6 answers.')
    expect(validatePoll({ ...valid, options: ['1', '2', '3', '4', '5', '6', '7'] })).toBe('A poll needs 2 to 6 answers.')
    expect(validatePoll({ ...valid, options: ['Yes', ' '] })).toMatch(/Fill in every answer/)
    expect(validatePoll({ ...valid, options: ['Yes', ' yes'] })).toBe('Each answer must be different.')
  })

  it('checks the question, barangays, and dates', () => {
    expect(validatePoll({ ...valid, question: 'Why' })).toMatch(/5 to 300/)
    expect(validatePoll({ ...valid, allBarangays: false, targetBarangayIds: [] })).toBe('Choose at least one barangay.')
    expect(validatePoll({ ...valid, closesAt: valid.opensAt })).toBe('The poll must close after it opens.')
    expect(validatePoll({ ...valid, closesAt: '' })).toBe('Set when the poll opens and closes.')
  })
})
