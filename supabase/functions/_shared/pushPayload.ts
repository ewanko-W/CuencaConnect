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
  kind: 'alert' | 'report_update' | 'critical_report' | 'verification_update'
  title: string
  body: string
  lang: 'en' | 'fil'
  /** One notification per alert or report: a newer one replaces it instead of stacking. */
  tag: string
  url: string
  /** Alerts only. */
  level?: AlertLevel
  /** Critical reports only: the notification stays until the admin acts on it. */
  requireInteraction?: boolean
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
  'moved_emergency',
  'moved_community_issue',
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
  critical: CriticalPushText
  verification: VerificationPushText
}

interface VerificationPushText {
  title: string
  /** Never the rejection reason: lock screens are visible to others. */
  events: Record<VerificationEvent, string>
}

interface CriticalPushText {
  /** "{category}" and "{barangay}" are replaced. */
  title: string
  titleNoBarangay: string
  /** "{name}" is replaced with the barangay name (not translated). */
  barangay: string
  body: string
  categories: Record<ReportCategory, string>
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

// ---------- Critical reports for admins (send-report-push) ----------

/** public.report_category */
export const REPORT_CATEGORIES = [
  'fire', 'flood', 'medical', 'accident', 'crime', 'other_emergency',
  'road', 'utilities', 'waste', 'health_sanitation', 'other_issue',
] as const
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]

/** One row of public.critical_push_recipients(report_id): active admins only. */
export interface CriticalPushRecipient {
  subscription_id: number
  endpoint: string
  p256dh: string
  auth_key: string
  language: 'en' | 'fil'
  report_id: string
  main_category: ReportCategory | null
  barangay_name: string | null
}

/** "Barangay Dita"; names that already start with "Barangay" are kept as written. */
export function barangayLabel(name: string | null | undefined, language: 'en' | 'fil'): string {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return ''
  if (/^(barangay|brgy\.?)\s/i.test(trimmed)) return trimmed
  return (REPORT_PUSH_TEXT[language] ?? REPORT_PUSH_TEXT.en).critical.barangay.replace('{name}', trimmed)
}

/** "Critical Report: Fire, Barangay Dita" (category and barangay only). */
export function criticalPushTitle(
  category: ReportCategory | null | undefined,
  barangayName: string | null | undefined,
  language: 'en' | 'fil',
): string {
  const text = (REPORT_PUSH_TEXT[language] ?? REPORT_PUSH_TEXT.en).critical
  const categoryText = text.categories[category ?? 'other_emergency'] ?? text.categories.other_emergency
  const barangay = barangayLabel(barangayName, language)
  const title = barangay
    ? text.title.replace('{category}', categoryText).replace('{barangay}', barangay)
    : text.titleNoBarangay.replace('{category}', categoryText)
  return shorten(title, 120)
}

/**
 * Built only from the main category, the barangay name, the language, and
 * the report id: never the description, media, or the reporter.
 */
export function buildCriticalPushPayload(recipient: CriticalPushRecipient): PushPayload {
  const language = recipient.language === 'fil' ? 'fil' : 'en'
  return {
    kind: 'critical_report',
    title: criticalPushTitle(recipient.main_category, recipient.barangay_name, language),
    body: REPORT_PUSH_TEXT[language].critical.body,
    lang: language,
    tag: `critical-${recipient.report_id}`,
    url: `/admin/command/${recipient.report_id}`,
    requireInteraction: true,
  }
}

/** Critical reports must reach admins now; after an hour the banner has taken over. */
export const CRITICAL_PUSH_OPTIONS = { TTL: 3600, urgency: 'high' as const }

// ---------- ID verification decisions (send-report-push, kind "verification") ----------

/** public.verification_notifications.event */
export const VERIFICATION_EVENTS = ['approved', 'rejected'] as const
export type VerificationEvent = (typeof VERIFICATION_EVENTS)[number]

/** One row of public.verification_push_recipients(notification_id). */
export interface VerificationPushRecipient {
  subscription_id: number
  endpoint: string
  p256dh: string
  auth_key: string
  language: 'en' | 'fil'
  event: VerificationEvent
}

/**
 * Built only from the event and the language: the text never includes the
 * rejection reason or the ID type. Opens /app/verify; one tag, so a newer
 * decision replaces the older notification.
 */
export function buildVerificationPushPayload(recipient: VerificationPushRecipient): PushPayload {
  const language = recipient.language === 'fil' ? 'fil' : 'en'
  const text = REPORT_PUSH_TEXT[language].verification
  const event = VERIFICATION_EVENTS.includes(recipient.event) ? recipient.event : 'rejected'
  return {
    kind: 'verification_update',
    title: text.title,
    body: text.events[event],
    lang: language,
    tag: 'verification',
    url: '/app/verify',
  }
}

/** A verification decision stays useful for a few days. */
export const VERIFICATION_PUSH_OPTIONS = { TTL: 3 * 24 * 3600, urgency: 'normal' as const }

/** Request kinds accepted by send-report-push; more can be added later. */
export type ReportPushRequest =
  | { kind: 'status_update'; notification_id: string }
  | { kind: 'critical_report'; report_id: string }
  | { kind: 'verification'; notification_id: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parseReportPushRequest(body: unknown): ReportPushRequest | null {
  if (typeof body !== 'object' || body === null) return null
  const { kind, notification_id: notificationId, report_id: reportId } = body as Record<string, unknown>
  if (kind === 'status_update' && typeof notificationId === 'string' && UUID.test(notificationId)) {
    return { kind, notification_id: notificationId }
  }
  if (kind === 'critical_report' && typeof reportId === 'string' && UUID.test(reportId)) {
    return { kind, report_id: reportId }
  }
  if (kind === 'verification' && typeof notificationId === 'string' && UUID.test(notificationId)) {
    return { kind, notification_id: notificationId }
  }
  return null
}
