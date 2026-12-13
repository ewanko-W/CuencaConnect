import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import {
  fetchUnreadVerificationNotifications,
  markVerificationNotificationsRead,
  subscribeToMyVerificationUpdates,
} from './api'
import { VerificationUpdatesContext, type VerificationUpdatesState } from './VerificationUpdatesContext'

/**
 * Tells the resident app when an admin approves or rejects the resident's
 * ID (Supabase Realtime on their own verification_notifications rows): the
 * profile is reloaded, so the verification gates open or show the reason at
 * once, and Home marks the status as new until /app/verify is opened.
 * Works without Web Push; does nothing for staff or when signed out.
 */
export function VerificationUpdatesProvider({ children }: { children: ReactNode }) {
  const { session, profile, refreshProfile } = useAuth()
  const userId = profile?.role === 'resident' ? (session?.user.id ?? null) : null
  const [hasUnread, setHasUnread] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!userId) return
    let active = true
    const load = () =>
      void fetchUnreadVerificationNotifications()
        .then((rows) => active && setHasUnread(rows.length > 0))
        .catch(() => {})
    load()
    const unsubscribe = subscribeToMyVerificationUpdates(userId, () => {
      if (!active) return
      setVersion((v) => v + 1)
      refreshProfile()
      load()
    })
    const onOnline = () => {
      load()
      refreshProfile()
    }
    window.addEventListener('online', onOnline)
    return () => {
      active = false
      unsubscribe()
      window.removeEventListener('online', onOnline)
    }
  }, [userId, refreshProfile])

  const markRead = useCallback(() => {
    if (!userId) return
    setHasUnread(false)
    markVerificationNotificationsRead().catch(() => {})
  }, [userId])

  const value = useMemo<VerificationUpdatesState>(() => ({ hasUnread, version, markRead }), [hasUnread, version, markRead])
  return <VerificationUpdatesContext.Provider value={value}>{children}</VerificationUpdatesContext.Provider>
}
