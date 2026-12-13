import { useEffect, useState } from 'react'
import { fetchPendingVerificationCount, subscribeToVerificationChanges } from '../../lib/verification/adminApi'

/**
 * The number of pending ID verifications for the admin sidebar badge.
 * Reloads on Realtime changes to id_verifications (submitted or reviewed),
 * on returning to the tab, and when the connection comes back.
 */
export function usePendingVerificationCount(): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let active = true
    const load = () =>
      void fetchPendingVerificationCount().then((n) => {
        if (active) setCount(n)
      })
    load()
    const unsubscribe = subscribeToVerificationChanges(load)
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
  }, [])

  return count
}
