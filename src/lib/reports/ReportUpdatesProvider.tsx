import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  fetchUnreadNotifications,
  markReportRead,
  subscribeToMyNotifications,
  type ReportNotification,
} from './notifications'
import { ReportUpdatesContext, type ReportUpdatesState } from './ReportUpdatesContext'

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
    const load = () => {
      void fetchUnreadNotifications()
        .then((rows) => {
          if (active) setUnread(rows)
        })
        .catch(() => {})
    }
    load()
    const unsubscribe = subscribeToMyNotifications(userId, (change) => {
      if (!active) return
      if (change.type === 'INSERT') setVersion((v) => v + 1)
      load()
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', load)
    return () => {
      active = false
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', load)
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
