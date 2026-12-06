import { createContext, useContext } from 'react'
import type { UnseenCritical } from '../../lib/admin/critical'

export interface CriticalSound {
  /** Web Audio exists in this browser. */
  supported: boolean
  /** Not muted (remembered in localStorage, cc.criticalSound). */
  on: boolean
  /** The browser allowed audio after a click or key press in this session. */
  unlocked: boolean
  enable: () => void
  toggleMute: () => void
}

export interface CriticalAlertsState {
  /** Open critical reports this admin has not seen, newest first. */
  items: UnseenCritical[]
  /** Marks a report as seen (stops this admin's banner and tone for it). */
  acknowledge: (reportId: string) => void
  /** Marks the report as seen and opens it in the Command Center. */
  open: (reportId: string) => void
  /** Marking as seen failed; the report is shown again. */
  failed: boolean
  sound: CriticalSound
}

export const CriticalAlertsContext = createContext<CriticalAlertsState>({
  items: [],
  acknowledge: () => {},
  open: () => {},
  failed: false,
  sound: { supported: false, on: true, unlocked: false, enable: () => {}, toggleMute: () => {} },
})

export function useCriticalAlerts(): CriticalAlertsState {
  return useContext(CriticalAlertsContext)
}
