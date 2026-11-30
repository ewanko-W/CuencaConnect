import { createContext, useContext } from 'react'
import type { Alert } from './types'

export interface AlertsState {
  /** Alerts for the user: municipality-wide, own barangay, and followed barangays. */
  alerts: Alert[]
  /** Every active alert in Cuenca (readable by every signed-in user). */
  allAlerts: Alert[]
  /** Own barangay first, then followed barangays. */
  myBarangayIds: number[]
  loading: boolean
  error: string | null
  /** True while the Realtime channel is subscribed. */
  live: boolean
  reload: () => void
}

export const AlertsContext = createContext<AlertsState>({
  alerts: [],
  allAlerts: [],
  myBarangayIds: [],
  loading: false,
  error: null,
  live: false,
  reload: () => {},
})

export function useAlerts(): AlertsState {
  return useContext(AlertsContext)
}
