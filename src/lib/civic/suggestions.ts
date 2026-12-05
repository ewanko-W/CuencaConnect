import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { Suggestion, SuggestionCategory, SuggestionStatus } from './types'

export const SUGGESTION_MIN = 10
export const SUGGESTION_MAX = 2000

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

/** Returns a translated error, or null when the suggestion can be sent. */
export function validateSuggestion(category: SuggestionCategory | '', message: string): string | null {
  if (!category) return i18n.t('resident.suggestions.errors.category')
  const length = message.trim().length
  if (length < SUGGESTION_MIN || length > SUGGESTION_MAX)
    return i18n.t('resident.suggestions.errors.message', { min: SUGGESTION_MIN, max: SUGGESTION_MAX.toLocaleString('en') })
  return null
}

/** Returns a translated error, or null when the reply can be saved. */
export function validateReply(status: SuggestionStatus, reply: string): string | null {
  if (reply.trim().length > SUGGESTION_MAX) return i18n.t('admin.suggestions.errors.replyLength')
  if (status === 'answered' && !reply.trim()) return i18n.t('admin.suggestions.errors.replyRequired')
  return null
}

const COLUMNS = 'id, category, message, status, reply, replied_at, created_at'

/** The signed-in resident's own suggestions (RLS shows only their own), newest first. */
export async function fetchMySuggestions(): Promise<Suggestion[]> {
  return check(
    await client().from('suggestions').select(COLUMNS).order('created_at', { ascending: false }).limit(100),
  ) as Suggestion[]
}

export async function sendSuggestion(category: SuggestionCategory, message: string): Promise<void> {
  check(await client().from('suggestions').insert({ category, message: message.trim() }))
}

/** Admin inbox: every suggestion with the sender's barangay (never the name). */
export async function fetchAllSuggestions(): Promise<Suggestion[]> {
  return check(
    await client()
      .from('suggestions')
      .select(`${COLUMNS}, barangay:barangays(name)`)
      .order('created_at', { ascending: false })
      .limit(500),
  ) as unknown as Suggestion[]
}

export async function replyToSuggestion(id: string, status: SuggestionStatus, reply: string): Promise<void> {
  check(await client().from('suggestions').update({ status, reply: reply.trim() || null }).eq('id', id))
}
