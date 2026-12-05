import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { Participation } from './types'

const NONE: Participation = { reports_sent: 0, confirmations_given: 0, polls_answered: 0, suggestions_sent: 0 }

/** The signed-in user's own activity counts (my_participation). */
export async function fetchMyParticipation(): Promise<Participation> {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  const { data, error } = await supabase.rpc('my_participation')
  if (error) throw new Error(error.message)
  return (data as Participation[] | null)?.[0] ?? NONE
}
