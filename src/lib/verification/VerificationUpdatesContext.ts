import { createContext, useContext } from 'react'

export interface VerificationUpdatesState {
  /** An admin decided on the resident's ID and they have not opened /app/verify since. */
  hasUnread: boolean
  /** Increases when a decision arrives: the verification page reloads. */
  version: number
  /** Marks the decision notifications as read (opening /app/verify). */
  markRead: () => void
}

export const VerificationUpdatesContext = createContext<VerificationUpdatesState>({
  hasUnread: false,
  version: 0,
  markRead: () => {},
})

export function useVerificationUpdates(): VerificationUpdatesState {
  return useContext(VerificationUpdatesContext)
}
