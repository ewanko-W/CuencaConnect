import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import { isRetryableError, offlineLoadMessage } from '../network'
import { supabase } from '../supabaseClient'
import { useShownTiming } from '../timing/hooks'
import { AlertsContext, type AlertsState } from './AlertsContext'
import { isAlertForBarangays, sortAlerts, type Alert } from './types'

const ALERT_COLUMNS = 'id, title_en, body_en, title_fil, body_fil, level, scope, target_barangay_ids, starts_at, expires_at'

type FetchResult = { alerts: Alert[]; barangayIds: number[]; error: null } | { alerts: null; barangayIds: null; error: string }

async function fetchAlerts(client: SupabaseClient): Promise<FetchResult> {
  try {
    const [alerts, mine] = await Promise.all([
      client.from('alerts').select(ALERT_COLUMNS),
      client.rpc('my_alert_barangay_ids'),
    ])
    const error = alerts.error ?? mine.error
    if (error) {
      return { alerts: null, barangayIds: null, error: isRetryableError(error) ? offlineLoadMessage() : error.message }
    }
    return { alerts: sortAlerts(alerts.data as Alert[]), barangayIds: (mine.data as number[] | null) ?? [], error: null }
  } catch (err) {
    return {
      alerts: null,
      barangayIds: null,
      error: isRetryableError(err) ? offlineLoadMessage() : i18n.t('common.somethingWentWrong'),
    }
  }
}

/**
 * Loads the alerts visible to the user (RLS applies barangay targeting and
 * expiry) and reloads them whenever Supabase Realtime reports a change to
 * the alerts table. Reloading, instead of applying the change payload,
 * keeps the list consistent with RLS (e.g., deactivated or expired alerts).
 */
export function AlertsProvider({
  children,
  client = supabase,
}: {
  children: ReactNode
  client?: SupabaseClient | null
}) {
  const [allAlerts, setAllAlerts] = useState<Alert[]>([])
  const [myBarangayIds, setMyBarangayIds] = useState<number[]>([])
  const [loading, setLoading] = useState(client !== null)
  const [error, setError] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  // Timing log (testing only): the first time an alert appears after a Realtime update.
  const liveReload = useRef(false)
  const shownIds = useMemo(() => (loading ? null : allAlerts.map((a) => a.id)), [allAlerts, loading])
  useShownTiming(shownIds, liveReload, 'alert_shown_in_app', 'alert')

  const apply = useCallback((result: FetchResult) => {
    setError(result.error)
    if (result.alerts) {
      setAllAlerts(result.alerts)
      setMyBarangayIds(result.barangayIds)
    }
    setLoading(false)
  }, [])

  const reload = useCallback(() => {
    if (client) void fetchAlerts(client).then(apply)
  }, [apply, client])

  useEffect(() => {
    if (!client) return
    let active = true
    const refresh = () =>
      void fetchAlerts(client).then((result) => {
        if (active) apply(result)
      })

    refresh()
    const channel = client
      .channel('alerts-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'alerts' }, () => {
        liveReload.current = true
        refresh()
      })
      .subscribe((status) => setLive(status === 'SUBSCRIBED'))

    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refresh)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refresh)
      void client.removeChannel(channel)
    }
  }, [apply, client])

  const value = useMemo<AlertsState>(() => {
    const alerts = allAlerts.filter((a) => isAlertForBarangays(a, myBarangayIds))
    return { alerts, allAlerts, myBarangayIds, loading, error, live, reload }
  }, [allAlerts, myBarangayIds, loading, error, live, reload])
  return <AlertsContext.Provider value={value}>{children}</AlertsContext.Provider>
}
