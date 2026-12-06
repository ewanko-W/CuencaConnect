import { useEffect, useRef, type MutableRefObject } from 'react'
import { afterPaint, NewIdTracker } from './newIds'
import { logTimingOnce, refreshTiming, type ClientTimingEvent } from './logger'

/**
 * Keeps the timing log state fresh for a signed-in area: reads it when the
 * area opens and when the tab becomes visible, and measures the clock
 * offset again after reconnecting. Does nothing visible.
 */
export function useTimingSync(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) return
    void refreshTiming()
    const onOnline = () => void refreshTiming({ resync: true })
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshTiming()
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [signedIn])
}

/**
 * Logs `event` once per item (on this device) when an item appears on screen
 * for the first time after a Realtime update. Set `liveRef.current = true` in
 * the Realtime handler before reloading; items present when the page opened,
 * or that appear after any other reload (filters, returning to the tab), are
 * not counted.
 */
export function useShownTiming(
  ids: readonly string[] | null,
  liveRef: MutableRefObject<boolean>,
  event: ClientTimingEvent,
  subjectType: 'report' | 'alert',
): void {
  const tracker = useRef<NewIdTracker | null>(null)
  useEffect(() => {
    if (!ids) return
    tracker.current ??= new NewIdTracker()
    const fresh = tracker.current.observe(ids, liveRef.current)
    liveRef.current = false
    if (fresh.length === 0) return
    afterPaint(() => {
      const at = Date.now()
      for (const id of fresh) logTimingOnce(`${event}:${id}`, { subjectType, event, subjectId: id, at })
    })
  }, [ids, liveRef, event, subjectType])
}
