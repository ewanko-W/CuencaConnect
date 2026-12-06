// Pure logic of the Web Push Edge Functions (send-alert-push and
// send-report-push), kept free of Deno APIs so Vitest can test it
// (src/test/pushPayload.test.ts runs it under Node).

import reportPushText from './reportPushText.json' with { type: 'json' }

export type AlertLevel = 'advisory' | 'warning' | 'emergency'

/** One row of public.alert_push_recipients(alert_id). */
export interface PushRecipient {
  subscription_id: number
  endpoint: string
  p256dh: string
  auth_key: string
  language: 'en' | 'fil'
  title: string
  body: string
  level: AlertLevel
}

/** What the service worker receives (src/sw/pushNotification.ts). */
export interface PushPayload {
  kind: 'alert' | 'report_update'
  title: string
  body: string
  lang: 'en' | 'fil'
  /** One notification per alert or report: a newer one replaces it instead of stacking. */
  tag: string
  url: string
  /** Alerts only. */
  level?: AlertLevel
}

/** Push services limit payloads to about 4 KB; alerts are kept short. */
export const MAX_BODY_CHARS = 240

/** Shortens text to MAX_BODY_CHARS, ending with an ellipsis. */
export function shorten(text: string, max = MAX_BODY_CHARS): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

export function buildPushPayload(alertId: string, recipient: PushRecipient): PushPayload {
  return {
    kind: 'alert',
    title: recipient.title,
    body: shorten(recipient.body),
    lang: recipient.language,
    tag: `alert-${alertId}`,
    url: '/app/alerts',
    level: recipient.level,
  }
}

/** Web Push urgency: emergencies and warnings may wake the phone. */
export function urgencyFor(level: AlertLevel): 'normal' | 'high' {
  return level === 'advisory' ? 'normal' : 'high'
}

/** How long the push service keeps trying to deliver (seconds). */
export function ttlFor(level: AlertLevel): number {
  return level === 'emergency' ? 6 * 3600 : 24 * 3600
}

/** 404/410 mean the subscription no longer exists and must be removed. */
export function deliveryStatus(httpStatus: number | undefined): 'sent' | 'gone' | 'failed' {
  if (httpStatus !== undefined && httpStatus >= 200 && httpStatus < 300) return 'sent'
  if (httpStatus === 404 || httpStatus === 410) return 'gone'
  return 'failed'
}

/** Checks the shared secret sent by the database trigger, in constant time. */
export function isAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret || header.length !== secret.length) return false
  let diff = 0
  for (let i = 0; i < secret.length; i++) diff |= header.charCodeAt(i) ^ secret.charCodeAt(i)
  return diff === 0
}

// ---------- Report status updates (send-report-push) ----------

/** public.report_notifications.event */
export const REPORT_EVENTS = [
  'accepted',
  'routed',
  'acknowledged',
  'in_progress',
  'resolved',
  'rejected',
  'duplicate',
  'reopened',
] as const
export type ReportEvent = (typeof REPORT_EVENTS)[number]

/** One row of public.report_push_recipients(notification_id). */
export interface ReportPushRecipient {
  subscription_id: number
  endpoint: string
  p256dh: string
  auth_key: string
  language: 'en' | 'fil'
  event: ReportEvent
  report_id: string
  /** Offices of a "routed" update, as written (office names are not translated). */
  office_names: string[]
}

interface ReportPushText {
  title: string
  /** "{offices}" is replaced with the office names. */
  events: Record<ReportEvent, string>
  /** Used when a "routed" update has no office names. */
  routedNoOffice: string
  and: string
}

/**
 * Fixed texts (reportPushText.json), shown on lock screens: they never
 * contain the description, remarks, return reasons, the review reason, or
 * anyone's name. Rejected and duplicate reports only say that the report
 * was reviewed. npm run i18n:review lists them in
 * docs/translation-review.md for group review.
 */
export const REPORT_PUSH_TEXT: Record<'en' | 'fil', ReportPushText> = reportPushText

/** "A", "A and B", "A, B and C" (or "at" in Filipino). */
export function joinNames(names: string[], and: string): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`
}

export function reportPushBody(event: ReportEvent, language: 'en' | 'fil', officeNames: string[] = []): string {
  const text = REPORT_PUSH_TEXT[language] ?? REPORT_PUSH_TEXT.en
  if (event === 'routed' && officeNames.length === 0) return text.routedNoOffice
  return shorten(text.events[event].replace('{offices}', joinNames(officeNames, text.and)))
}

/**
 * Built only from the event, the language, the office names, and the report
 * id: nothing else in the recipient row reaches the notification.
 */
export function buildReportPushPayload(recipient: ReportPushRecipient): PushPayload {
  const language = recipient.language === 'fil' ? 'fil' : 'en'
  return {
    kind: 'report_update',
    title: REPORT_PUSH_TEXT[language].title,
    body: reportPushBody(recipient.event, language, recipient.office_names ?? []),
    lang: language,
    tag: `report-${recipient.report_id}`,
    url: `/app/reports/${recipient.report_id}`,
  }
}

/** Report updates are useful for a day and never need to wake the phone. */
export const REPORT_PUSH_OPTIONS = { TTL: 24 * 3600, urgency: 'normal' as const }

/** Request kinds accepted by send-report-push; more can be added later. */
export type ReportPushRequest = { kind: 'status_update'; notification_id: string }

export function parseReportPushRequest(body: unknown): ReportPushRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const { kind, notification_id: id } = body as Record<string, unknown>
  if (kind === 'status_update' && typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)) {
    return { kind, notification_id: id }
  }
  return null
}
