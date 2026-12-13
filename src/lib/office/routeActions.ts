import i18n from '../../i18n'
import type { RouteStatus } from '../reports/types'

export interface RouteAction {
  to: RouteStatus
  label: string
  /** set_route_status requires a remark (reopening resolved work). */
  needsRemark: boolean
}

/**
 * Mirrors the transitions allowed by public.set_route_status() so the UI
 * only offers valid buttons; the database remains the authority. A
 * returned route has no actions: only an admin can send it back.
 */
export const ROUTE_TRANSITIONS: Record<RouteStatus, RouteStatus[]> = {
  new: ['acknowledged', 'in_progress', 'resolved'],
  acknowledged: ['in_progress', 'resolved'],
  in_progress: ['resolved'],
  resolved: ['in_progress'],
  returned: [],
}

export function routeActions(status: RouteStatus): RouteAction[] {
  return ROUTE_TRANSITIONS[status].map((to) => ({
    to,
    label: status === 'resolved' ? i18n.t('office.report.reopen') : i18n.t(`office.report.markAs.${to as 'acknowledged'}`),
    needsRemark: status === 'resolved',
  }))
}

/** Open work can be returned to the municipality (return_report). */
export function canReturn(status: RouteStatus): boolean {
  return status === 'new' || status === 'acknowledged' || status === 'in_progress'
}
