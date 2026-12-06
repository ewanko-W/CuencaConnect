import i18n from '../../i18n'
import { isRetryableError, sendReport, type SendOptions } from './api'
import { deleteDraft, saveDraft } from './outbox'
import { logTiming, type TimingErrorType } from '../timing/logger'
import { draftTypeAndCategories } from './reportTypes'
import type { ReportDraft } from './types'

export type SubmitOutcome =
  | { kind: 'sent'; reportId: string }
  | { kind: 'saved'; reason: 'offline' | 'network'; message: string }

export interface SubmitDeps {
  send: (draft: ReportDraft, options?: SendOptions) => Promise<string>
  save: (draft: ReportDraft) => Promise<void>
  remove: (clientUuid: string) => Promise<void>
  isOnline: () => boolean
}

const defaultDeps: SubmitDeps = {
  send: sendReport,
  save: saveDraft,
  remove: deleteDraft,
  isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
}

/** Timing log (testing only; does nothing while the log is off). */
function logOutcome(draft: ReportDraft, outcome: { reportId?: string; errorType?: TimingErrorType }, queuedOffline: boolean) {
  logTiming({
    subjectType: 'report',
    event: outcome.reportId ? 'report_sent' : 'report_send_failed',
    subjectId: outcome.reportId ?? null,
    clientRef: draft.clientUuid,
    queuedOffline,
    errorType: outcome.errorType,
    reportType: draftTypeAndCategories(draft).reportType,
  })
}

/**
 * Tries to send a report. If the device is offline or the connection fails,
 * the draft is kept in the outbox for a later retry. Rule violations (e.g.,
 * not verified, outside Cuenca) are thrown so the form can show them.
 */
export async function submitOrSave(
  draft: ReportDraft,
  deps: SubmitDeps = defaultDeps,
  options: SendOptions = {},
): Promise<SubmitOutcome> {
  return attempt(draft, deps, options, false)
}

async function attempt(
  draft: ReportDraft,
  deps: SubmitDeps,
  options: SendOptions,
  fromOutbox: boolean,
): Promise<SubmitOutcome> {
  if (!deps.isOnline()) {
    await deps.save({ ...draft, lastError: i18n.t('resident.myReports.offlineSaved') })
    if (!fromOutbox) logOutcome(draft, { errorType: 'offline' }, true)
    return { kind: 'saved', reason: 'offline', message: i18n.t('resident.report.savedOffline') }
  }

  try {
    const reportId = await deps.send(draft, options)
    logOutcome(draft, { reportId }, fromOutbox)
    await deps.remove(draft.clientUuid) // in case it was a retry of a saved draft
    return { kind: 'sent', reportId }
  } catch (error) {
    if (!isRetryableError(error)) {
      logOutcome(draft, { errorType: 'rule' }, fromOutbox)
      throw error
    }
    await deps.save({
      ...draft,
      attempts: draft.attempts + 1,
      lastError: error instanceof Error ? error.message : 'Network error',
    })
    if (!fromOutbox) logOutcome(draft, { errorType: 'network' }, true)
    return { kind: 'saved', reason: 'network', message: i18n.t('resident.report.savedNetwork') }
  }
}

/**
 * Retries a saved draft; throws rule violations, keeps it on network errors.
 * For the timing log, only its final outcome is recorded (repeated
 * connection failures while retrying are not new attempts).
 */
export async function retryDraft(draft: ReportDraft, deps: SubmitDeps = defaultDeps): Promise<SubmitOutcome> {
  return attempt(draft, deps, {}, true)
}
