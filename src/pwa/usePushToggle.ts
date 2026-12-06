import { useEffect, useState } from 'react'
import { currentSubscription, disablePush, enablePush, pushSupport, type PushSupport } from './push'

export type PushToggleState = 'loading' | 'on' | 'off'
export type PushToggleProblem = 'denied' | 'failed'

export interface PushToggle {
  support: PushSupport
  state: PushToggleState
  busy: boolean
  /** Why the last toggle did not work; the caller shows its own text. */
  problem: PushToggleProblem | null
  toggle: () => Promise<void>
}

/**
 * Turns Web Push on or off for this browser (save_push_subscription and
 * delete_push_subscription through ./push). Shared by the resident Profile
 * (PushSettings) and the admin header: one subscription per browser serves
 * alerts, report updates, and, for admins, critical reports.
 */
export function usePushToggle(): PushToggle {
  const support = pushSupport()
  const [state, setState] = useState<PushToggleState>(support === 'supported' ? 'loading' : 'off')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<PushToggleProblem | null>(null)

  useEffect(() => {
    if (support !== 'supported') return
    let active = true
    currentSubscription()
      .then((sub) => {
        if (active) setState(sub ? 'on' : 'off')
      })
      .catch(() => {
        if (active) setState('off')
      })
    return () => {
      active = false
    }
  }, [support])

  async function toggle() {
    setBusy(true)
    setProblem(null)
    try {
      if (state === 'on') {
        await disablePush()
        setState('off')
      } else if ((await enablePush()) === 'enabled') {
        setState('on')
      } else {
        setProblem('denied')
      }
    } catch {
      setProblem('failed')
    } finally {
      setBusy(false)
    }
  }

  return { support, state, busy, problem, toggle }
}
