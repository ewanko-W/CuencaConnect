import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../supabaseClient'

/** Barangays a user may follow besides their own (followed_barangays trigger). */
export const MAX_FOLLOWED_BARANGAYS = 5

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

/** The signed-in user's followed barangays (RLS: own rows only), oldest first. */
export async function fetchFollowedBarangays(): Promise<number[]> {
  const { data, error } = await client()
    .from('followed_barangays')
    .select('barangay_id')
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as { barangay_id: number }[]).map((row) => row.barangay_id)
}

export async function followBarangay(barangayId: number): Promise<void> {
  const { error } = await client().from('followed_barangays').insert({ barangay_id: barangayId })
  if (error) throw new Error(error.message)
}

export async function unfollowBarangay(barangayId: number): Promise<void> {
  const { error } = await client().from('followed_barangays').delete().eq('barangay_id', barangayId)
  if (error) throw new Error(error.message)
}
