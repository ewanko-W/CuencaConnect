// Edge Function: sends a new alert as a Web Push notification.
//
// Called by the alerts insert trigger (public.notify_alert_push, through
// pg_net) with {"alert_id": "..."} and the x-alert-push-secret header. The
// recipients and their language come from public.alert_push_recipients;
// each attempt is logged with public.record_push_delivery, which removes
// subscriptions the push service reports as gone.
//
// Secrets (never committed): ALERT_PUSH_SECRET, VAPID_PUBLIC_KEY,
// VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: or https: contact for the
// push services). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided
// by Supabase. See README, "Web Push".
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import {
  buildPushPayload,
  deliveryStatus,
  isAuthorized,
  ttlFor,
  urgencyFor,
  type PushRecipient,
} from '../_shared/pushPayload.ts'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!isAuthorized(req.headers.get('x-alert-push-secret'), Deno.env.get('ALERT_PUSH_SECRET'))) {
    return json(401, { error: 'unauthorized' })
  }

  const { alert_id: alertId } = (await req.json().catch(() => ({}))) as { alert_id?: string }
  if (!alertId) return json(400, { error: 'alert_id is required' })

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  const subject = Deno.env.get('VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) return json(500, { error: 'VAPID keys are not configured' })
  webpush.setVapidDetails(subject, publicKey, privateKey)

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data, error } = await supabase.rpc('alert_push_recipients', { p_alert_id: alertId })
  if (error) return json(500, { error: error.message })

  const recipients = (data ?? []) as PushRecipient[]
  const counts = { sent: 0, gone: 0, failed: 0 }
  for (const recipient of recipients) {
    let httpStatus: number | undefined
    try {
      const result = await webpush.sendNotification(
        { endpoint: recipient.endpoint, keys: { p256dh: recipient.p256dh, auth: recipient.auth_key } },
        JSON.stringify(buildPushPayload(alertId, recipient)),
        { TTL: ttlFor(recipient.level), urgency: urgencyFor(recipient.level) },
      )
      httpStatus = result.statusCode
    } catch (err) {
      httpStatus = (err as { statusCode?: number }).statusCode
    }
    const status = deliveryStatus(httpStatus)
    counts[status] += 1
    await supabase.rpc('record_push_delivery', {
      p_alert_id: alertId,
      p_subscription_id: recipient.subscription_id,
      p_status: status,
      p_http_status: httpStatus ?? null,
    })
  }
  return json(200, { alert_id: alertId, recipients: recipients.length, ...counts })
})
