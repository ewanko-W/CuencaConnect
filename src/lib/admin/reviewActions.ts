import i18n from '../../i18n'
import type { ReviewStatus } from './types'

export interface ReviewAction {
  to: ReviewStatus
  label: string
  /** review_report requires a reason for this decision (shown to the resident). */
  needsReason: boolean
  tone: 'primary' | 'default' | 'danger'
}

/**
 * Mirrors the transitions allowed by public.review_report() so the UI only
 * offers valid buttons. The database remains the authority. Reopening sends
 * a rejected or duplicate report back to 'pending'.
 */
export const REVIEW_TRANSITIONS: Record<ReviewStatus, ReviewStatus[]> = {
  pending: ['accepted', 'rejected', 'duplicate'],
  accepted: ['rejected', 'duplicate'],
  rejected: ['pending'],
  duplicate: ['pending'],
}

function label(to: ReviewStatus): string {
  switch (to) {
    case 'accepted':
      return i18n.t('admin.review.accept')
    case 'rejected':
      return i18n.t('admin.review.reject')
    case 'duplicate':
      return i18n.t('admin.review.markDuplicate')
    default:
      return i18n.t('admin.review.reopen')
  }
}

export function reviewActions(review: ReviewStatus): ReviewAction[] {
  return REVIEW_TRANSITIONS[review].map((to) => ({
    to,
    label: label(to),
    needsReason: to !== 'accepted',
    tone: to === 'accepted' ? 'primary' : to === 'pending' ? 'default' : 'danger',
  }))
}

/** Rejected and duplicate reports must be reopened before they can be routed. */
export function canRoute(review: ReviewStatus): boolean {
  return review === 'pending' || review === 'accepted'
}
