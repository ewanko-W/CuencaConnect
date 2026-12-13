import { createContext, useContext } from 'react'

export interface ReportUpdatesState {
  /** Number of unread report updates (the My Reports badge). */
  unreadCount: number
  /** Reports with at least one unread update. */
  unreadReportIds: string[]
  /** Increases whenever a new update arrives: pages reload their data. */
  version: number
  /** Marks a report's updates as read (opening the report). */
  markRead: (reportId: string) => void
}

export const ReportUpdatesContext = createContext<ReportUpdatesState>({
  unreadCount: 0,
  unreadReportIds: [],
  version: 0,
  markRead: () => {},
})

export function useReportUpdates(): ReportUpdatesState {
  return useContext(ReportUpdatesContext)
}
