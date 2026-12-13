import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  fetchUnreadNotifications,
  markReportRead,
  subscribeToMyNotifications,
  type ReportNotification,
} from './notifications'
import { ReportUpdatesContext, type ReportUpdatesState } from './ReportUpdatesContext'
import { afterPaint } from '../timing/newIds'
import { logTimingOnce } from '../timing/logger'

/**
 * Keeps the resident's unread report updates and tells pages to reload when
 * a new one arrives (Supabase Realtime on their own report_notifications
 * rows). Works without Web Push; does nothing when signed out or when
 * Supabase is not configured.
 */
export function ReportUpdatesProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [unread, setUnread] = useState<ReportNotification[]>([])
  const [version, setVersion] = useState(0)

  const refresh = useCallback(async () => {
    try {
      setUnread(await fetchUnreadNotifications())
    } catch {
      // Offline or not allowed: keep what is shown; the next change retries.
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    let active = true
    const load = (onShown?: () => void) => {
      void fetchUnreadNotifications()
        .then((rows) => {
          if (!active) return
          setUnread(rows)
          if (onShown) afterPaint(onShown)
        })
        .catch(() => {})
    }
    load()
    const unsubscribe = subscribeToMyNotifications(userId, (change) => {
      if (!active) return
      if (change.type !== 'INSERT') return load()
      setVersion((v) => v + 1)
      // Timing log (testing only): when the new update is shown, once per update.
      const { id, reportId } = change
      load(
        id && reportId
          ? () =>
              logTimingOnce(`status_update_shown:${id}`, {
                subjectType: 'report',
                event: 'status_update_shown',
                subjectId: reportId,
                at: Date.now(),
              })
          : undefined,
      )
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    const onOnline = () => load()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => {
      active = false
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
    }
  }, [userId])

  const markRead = useCallback(
    (reportId: string) => {
      setUnread((rows) => (rows.some((n) => n.report_id === reportId) ? rows.filter((n) => n.report_id !== reportId) : rows))
      markReportRead(reportId).catch(() => void refresh())
    },
    [refresh],
  )

  const value = useMemo<ReportUpdatesState>(() => {
    const visible = userId ? unread : []
    return {
      unreadCount: visible.length,
      unreadReportIds: [...new Set(visible.map((n) => n.report_id))],
      version,
      markRead,
    }
  }, [markRead, unread, userId, version])
  return <ReportUpdatesContext.Provider value={value}>{children}</ReportUpdatesContext.Provider>
}
