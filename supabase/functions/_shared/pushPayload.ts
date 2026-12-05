// Pure logic of the send-alert-push Edge Function, kept free of Deno APIs
// so Vitest can test it (src/... runs it under Node).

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

/** What the service worker receives (src/sw/service-worker.ts). */
export interface PushPayload {
  title: string
  body: string
  lang: 'en' | 'fil'
  /** One notification per alert: a resend replaces it instead of stacking. */
  tag: string
  url: string
  level: AlertLevel
}

/** Push services limit payloads to about 4 KB; alerts are kept short. */
export const MAX_BODY_CHARS = 240

export function buildPushPayload(alertId: string, recipient: PushRecipient): PushPayload {
  const body =
    recipient.body.length > MAX_BODY_CHARS ? `${recipient.body.slice(0, MAX_BODY_CHARS - 1).trimEnd()}…` : recipient.body
  return {
    title: recipient.title,
    body,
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
