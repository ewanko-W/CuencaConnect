import type { ReportEvent } from '../../../supabase/functions/_shared/pushPayload'
import { supabase } from '../supabaseClient'

/** One row of public.report_notifications (RLS: the signed-in user's own rows). */
export interface ReportNotification {
  id: string
  report_id: string
  event: ReportEvent
  office_ids: number[]
  created_at: string
  read_at: string | null
}

export type NotificationChange = { type: 'INSERT' | 'UPDATE' | 'DELETE'; reportId: string | null; id?: string | null }

const COLUMNS = 'id, report_id, event, office_ids, created_at, read_at'

/** The user's unread report updates, newest first (empty without Supabase). */
export async function fetchUnreadNotifications(): Promise<ReportNotification[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('report_notifications')
    .select(COLUMNS)
    .is('read_at', null)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return (data ?? []) as ReportNotification[]
}

/** Marks the user's unread updates for one report as read. */
export async function markReportRead(reportId: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.rpc('mark_report_notifications_read', { p_report_id: reportId })
  if (error) throw new Error(error.message)
}

/**
 * Listens for the user's own notification rows through Supabase Realtime.
 * Residents cannot read the reports table, so a new row is the signal that
 * one of their reports changed. Returns the unsubscribe function.
 */
export function subscribeToMyNotifications(userId: string, onChange: (change: NotificationChange) => void): () => void {
  const client = supabase
  if (!client) return () => {}
  const channel = client
    .channel(`report-notifications-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'report_notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = (payload.new ?? payload.old ?? {}) as Partial<ReportNotification>
        onChange({ type: payload.eventType, reportId: row.report_id ?? null, id: row.id ?? null })
      },
    )
    .subscribe()
  return () => {
    void client.removeChannel(channel)
  }
}
