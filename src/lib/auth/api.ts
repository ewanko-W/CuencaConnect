import i18n from '../../i18n'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '../supabaseClient'
import type { Barangay, Profile } from './types'

/** Must equal public.current_consent_version() in the database. */
export const CONSENT_VERSION = '2026-12-v3'

const PROFILE_COLUMNS = 'id, role, display_name, barangay_id, office_id, verification_status, language, consent_version, notify_report_updates'

function requireClient(client: SupabaseClient | null = supabase): SupabaseClient {
  if (!client) {
    throw new Error(i18n.t('common.notConfigured'))
  }
  return client
}

export async function fetchProfile(client: SupabaseClient, userId: string): Promise<Profile> {
  const { data, error } = await client
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .single()
  if (error) throw new Error(error.message)
  return data as Profile
}

/** Records acceptance of the current privacy notice (server time, audited). */
export async function acceptCurrentConsent(): Promise<void> {
  const { error } = await requireClient().rpc('accept_current_consent')
  if (error) throw new Error(error.message)
}

export async function fetchBarangays(): Promise<Barangay[]> {
  const { data, error } = await requireClient().from('barangays').select('id, name').order('id')
  if (error) throw new Error(error.message)
  return data as Barangay[]
}

export interface SignUpParams {
  email: string
  password: string
  displayName: string
  barangayId: number
  language: 'en' | 'fil'
}

/**
 * Registers a resident. The role is never sent: the database always creates
 * a resident. Consent is sent as metadata and checked by handle_new_user.
 * Returns whether the user must confirm their email before signing in.
 */
export async function signUpResident(params: SignUpParams): Promise<{ needsEmailConfirmation: boolean }> {
  const { data, error } = await requireClient().auth.signUp({
    email: params.email.trim(),
    password: params.password,
    options: {
      data: {
        display_name: params.displayName.trim(),
        barangay_id: String(params.barangayId),
        consent_given: 'true',
        consent_version: CONSENT_VERSION,
        language: params.language,
      },
    },
  })
  if (error) throw new Error(friendlyAuthError(error.message))
  return { needsEmailConfirmation: data.session === null }
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { error } = await requireClient().auth.signInWithPassword({ email: email.trim(), password })
  if (error) throw new Error(friendlyAuthError(error.message))
}

export function friendlyAuthError(message: string): string {
  if (/database error saving new user/i.test(message)) return i18n.t('auth.errors.registrationRejected')
  if (/invalid login credentials/i.test(message)) return i18n.t('auth.errors.invalidCredentials')
  if (/password should|weak password|at least one character/i.test(message)) {
    return i18n.t('auth.errors.password', { min: 8 })
  }
  if (/email not confirmed/i.test(message)) return i18n.t('auth.errors.emailNotConfirmed')
  return message
}

/** Saves whether report updates are sent as Web Push; RLS limits it to the user's own profile. */
export async function updateNotifyReportUpdates(userId: string, on: boolean): Promise<void> {
  const { error } = await requireClient().from('profiles').update({ notify_report_updates: on }).eq('id', userId)
  if (error) throw new Error(error.message)
}

/** Saves the user's language; RLS limits the update to their own profile. */
export async function updateProfileLanguage(userId: string, language: 'en' | 'fil'): Promise<void> {
  const { error } = await requireClient().from('profiles').update({ language }).eq('id', userId)
  if (error) throw new Error(error.message)
}
