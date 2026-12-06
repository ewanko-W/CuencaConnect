// Deno side of the Web Push Edge Functions (send-alert-push and
// send-report-push): request checks, VAPID setup, the service-role client,
// and the send-and-record loop. The pure logic is in ./pushPayload.ts.
//
// Secrets (never committed): ALERT_PUSH_SECRET, VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY, VAPID_SUBJECT. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. See README, "Web Push".
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { deliveryStatus, isAuthorized, type PushPayload } from './pushPayload.ts'

/** Header carrying the shared secret sent by the database triggers. */
export const SECRET_HEADER = 'x-alert-push-secret'

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Returns an error response when the request is not a POST with the shared secret. */
export function rejectRequest(req: Request): Response | null {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!isAuthorized(req.headers.get(SECRET_HEADER), Deno.env.get('ALERT_PUSH_SECRET'))) {
    return json(401, { error: 'unauthorized' })
  }
  return null
}

/** Sets the VAPID details; false when a key is missing. */
export function configureVapid(): boolean {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) return false
  webpush.setVapidDetails(subject, publicKey, privateKey)
  return true
}

/** The service-role client exists only inside the Edge Function. */
export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
}

export interface Subscriber {
  subscription_id: number
  endpoint: string
  p256dh: string
  auth_key: string
}

export type DeliveryCounts = { sent: number; gone: number; failed: number }

/**
 * Sends one notification per recipient and reports each result to `record`
 * (which logs it and removes subscriptions the push service reports as gone).
 */
export async function deliverAll<R extends Subscriber>(
  recipients: R[],
  payloadFor: (recipient: R) => PushPayload,
  optionsFor: (recipient: R) => { TTL: number; urgency: 'normal' | 'high' },
  record: (recipient: R, status: keyof DeliveryCounts, httpStatus: number | null) => Promise<unknown>,
): Promise<DeliveryCounts> {
  const counts: DeliveryCounts = { sent: 0, gone: 0, failed: 0 }
  for (const recipient of recipients) {
    let httpStatus: number | undefined
    try {
      const result = await webpush.sendNotification(
        { endpoint: recipient.endpoint, keys: { p256dh: recipient.p256dh, auth: recipient.auth_key } },
        JSON.stringify(payloadFor(recipient)),
        optionsFor(recipient),
      )
      httpStatus = result.statusCode
    } catch (err) {
      httpStatus = (err as { statusCode?: number }).statusCode
    }
    const status = deliveryStatus(httpStatus)
    counts[status] += 1
    await record(recipient, status, httpStatus ?? null)
  }
  return counts
}
