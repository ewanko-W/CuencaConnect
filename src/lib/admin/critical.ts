import i18n from '../../i18n'
import type { ReportCategory } from '../reports/types'
import { supabase } from '../supabaseClient'

/**
 * Critical report alerts for admins (migration 20261207000100). Only the
 * id, main category, barangay, and time: never the description or the
 * reporter. Acknowledging stops this admin's banner and tone only; the
 * report stays in the Critical panel of the Command Center.
 */
export interface UnseenCritical {
  id: string
  main_category: ReportCategory | null
  barangay_name: string | null
  created_at: string
}

/** Open critical reports this admin has not seen, newest first. */
export async function fetchUnseenCritical(): Promise<UnseenCritical[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('unseen_critical_reports')
  if (error) throw new Error(error.message)
  return (data ?? []) as UnseenCritical[]
}

/** Records that this admin has seen the report (audited once). */
export async function acknowledgeCritical(reportId: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.rpc('acknowledge_critical_report', { p_report_id: reportId })
  if (error) throw new Error(error.message)
}

/**
 * Calls onChange on any change to reports the admin can read. Its own
 * channel, so it does not clash with the Command Center's "admin-reports".
 */
export function subscribeToCriticalChanges(onChange: () => void): () => void {
  if (!supabase) return () => {}
  const sb = supabase
  const channel = sb
    .channel('admin-critical')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, onChange)
    .subscribe()
  return () => {
    void sb.removeChannel(channel)
  }
}

/** Mute setting for the critical report tone, remembered in this browser. */
export const SOUND_STORAGE_KEY = 'cc.criticalSound'

export function readSoundSetting(): boolean {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveSoundSetting(on: boolean): void {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // Private mode or storage full: the setting lasts for this page only.
  }
}

/**
 * "Barangay Dita"; names that already start with "Barangay" (such as
 * "Barangay 1 (Poblacion)") are shown as written. Empty when unknown.
 */
export function barangayText(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return ''
  if (/^(barangay|brgy\.?)\s/i.test(trimmed)) return trimmed
  return i18n.t('admin.critical.barangay', { name: trimmed })
}
