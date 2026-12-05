import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import { fromLocalInput, toLocalInput } from './announcements'
import type { BarangayResult, PollDetail, PollInput, PollOption, PollPhase, PollResult, PollSummary } from './types'

export const MIN_POLL_OPTIONS = 2
export const MAX_POLL_OPTIONS = 6

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

// ---------------------------------------------------------------------------
// Pure helpers (tested without a database)
// ---------------------------------------------------------------------------

/** Upcoming before opens_at, closed from closes_at (the database uses the same rule). */
export function pollPhase(poll: Pick<PollSummary, 'opens_at' | 'closes_at'>, now: Date = new Date()): PollPhase {
  if (now < new Date(poll.opens_at)) return 'upcoming'
  if (now >= new Date(poll.closes_at)) return 'closed'
  return 'open'
}

/** Results show to admins, after the resident votes, or once the poll closes. */
export function canSeeResults(poll: Pick<PollSummary, 'opens_at' | 'closes_at' | 'my_option_id'>, isAdmin: boolean, now?: Date): boolean {
  return isAdmin || poll.my_option_id !== null || pollPhase(poll, now) === 'closed'
}

/**
 * Whole-number percentages that add up to 100 (largest remainder; ties go
 * to the earlier option). All zeros when there are no votes.
 */
export function percentages(votes: number[]): number[] {
  const total = votes.reduce((sum, v) => sum + v, 0)
  if (total === 0) return votes.map(() => 0)
  const exact = votes.map((v) => (v * 100) / total)
  const result = exact.map(Math.floor)
  let left = 100 - result.reduce((sum, v) => sum + v, 0)
  const order = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  for (const { index } of order) {
    if (left === 0) break
    result[index] += 1
    left -= 1
  }
  return result
}

const PHASE_ORDER: Record<PollPhase, number> = { open: 0, upcoming: 1, closed: 2 }

/** Open polls first (closing soonest), then upcoming (opening soonest), then closed (latest first). */
export function sortPolls<T extends Pick<PollSummary, 'opens_at' | 'closes_at'>>(items: T[], now: Date = new Date()): T[] {
  const key = (p: T) => {
    const phase = pollPhase(p, now)
    if (phase === 'open') return new Date(p.closes_at).getTime()
    if (phase === 'upcoming') return new Date(p.opens_at).getTime()
    return -new Date(p.closes_at).getTime()
  }
  return [...items].sort((a, b) => PHASE_ORDER[pollPhase(a, now)] - PHASE_ORDER[pollPhase(b, now)] || key(a) - key(b))
}

export function emptyPoll(now: Date = new Date()): PollInput {
  const inAWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  return {
    question: '',
    description: '',
    allBarangays: true,
    targetBarangayIds: [],
    opensAt: toLocalInput(now.toISOString()),
    closesAt: toLocalInput(inAWeek.toISOString()),
    isPublished: false,
    options: ['', ''],
  }
}

export function pollInput(poll: PollDetail): PollInput {
  return {
    question: poll.question,
    description: poll.description ?? '',
    allBarangays: poll.target_barangay_ids.length === 0,
    targetBarangayIds: poll.target_barangay_ids,
    opensAt: toLocalInput(poll.opens_at),
    closesAt: toLocalInput(poll.closes_at),
    isPublished: poll.is_published,
    options: poll.options.map((o) => o.label),
  }
}

/** Returns a translated error, or null when the poll can be saved. */
export function validatePoll(input: PollInput): string | null {
  const question = input.question.trim()
  if (question.length < 5 || question.length > 300) return i18n.t('admin.polls.errors.question')
  if (input.description.trim().length > 1000) return i18n.t('admin.polls.errors.description')
  const options = input.options.map((o) => o.trim())
  if (options.length < MIN_POLL_OPTIONS || options.length > MAX_POLL_OPTIONS)
    return i18n.t('admin.polls.errors.optionCount', { min: MIN_POLL_OPTIONS, max: MAX_POLL_OPTIONS })
  if (options.some((o) => o === '')) return i18n.t('admin.polls.errors.optionEmpty')
  if (options.some((o) => o.length > 150)) return i18n.t('admin.polls.errors.optionLength')
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return i18n.t('admin.polls.errors.optionDuplicate')
  if (!input.allBarangays && input.targetBarangayIds.length === 0) return i18n.t('admin.polls.errors.barangays')
  const opens = fromLocalInput(input.opensAt)
  const closes = fromLocalInput(input.closesAt)
  if (!input.opensAt || !input.closesAt || Number.isNaN(opens.getTime()) || Number.isNaN(closes.getTime()))
    return i18n.t('admin.polls.errors.dates')
  if (closes <= opens) return i18n.t('admin.polls.errors.closesBeforeOpens')
  return null
}

/** The arguments of save_poll for a form. */
export function pollArgs(input: PollInput, id: string | null) {
  return {
    p_id: id,
    p_question: input.question.trim(),
    p_description: input.description.trim() || null,
    p_targets: input.allBarangays ? [] : [...input.targetBarangayIds].sort((a, b) => a - b),
    p_opens_at: fromLocalInput(input.opensAt).toISOString(),
    p_closes_at: fromLocalInput(input.closesAt).toISOString(),
    p_published: input.isPublished,
    p_options: input.options.map((o) => o.trim()),
  }
}

// ---------------------------------------------------------------------------
// Residents and admins (RLS decides what is visible)
// ---------------------------------------------------------------------------
const LIST_COLUMNS = `id, question, description, target_barangay_ids, opens_at, closes_at, is_published, created_at,
  updated_at, phase, option_count, my_option_id, vote_count`

export async function fetchPolls(): Promise<PollSummary[]> {
  const rows = check(await client().from('poll_list').select(LIST_COLUMNS).limit(200)) as PollSummary[]
  return sortPolls(rows)
}

export async function fetchPoll(id: string): Promise<PollDetail | null> {
  const db = client()
  const poll = check(await db.from('poll_list').select(LIST_COLUMNS).eq('id', id).maybeSingle()) as PollSummary | null
  if (!poll) return null
  const options = check(
    await db.from('poll_options').select('id, position, label').eq('poll_id', id).order('position'),
  ) as PollOption[]
  return { ...poll, options }
}

/** Casts the signed-in resident's one vote (it cannot be changed). */
export async function vote(pollId: string, optionId: string): Promise<void> {
  check(await client().from('poll_votes').insert({ poll_id: pollId, option_id: optionId }))
}

export async function fetchResults(pollId: string): Promise<PollResult[]> {
  return (check(await client().rpc('poll_results', { p_poll_id: pollId })) as PollResult[] | null) ?? []
}

// ---------------------------------------------------------------------------
// Admins
// ---------------------------------------------------------------------------
export async function fetchResultsByBarangay(pollId: string): Promise<BarangayResult[]> {
  return (check(await client().rpc('poll_results_by_barangay', { p_poll_id: pollId })) as BarangayResult[] | null) ?? []
}

/** Creates or updates a poll with its options in one step; returns its id. */
export async function savePoll(input: PollInput, id: string | null): Promise<string> {
  return check(await client().rpc('save_poll', pollArgs(input, id))) as string
}

export async function closePollNow(pollId: string): Promise<void> {
  check(await client().rpc('close_poll_now', { p_poll_id: pollId }))
}

export async function deletePoll(pollId: string): Promise<void> {
  check(await client().from('polls').delete().eq('id', pollId))
}
