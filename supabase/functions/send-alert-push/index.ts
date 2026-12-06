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
import { buildPushPayload, ttlFor, urgencyFor, type PushRecipient } from '../_shared/pushPayload.ts'
import { configureVapid, deliverAll, json, rejectRequest, serviceClient } from '../_shared/webPush.ts'

Deno.serve(async (req) => {
  const rejected = rejectRequest(req)
  if (rejected) return rejected

  const { alert_id: alertId } = (await req.json().catch(() => ({}))) as { alert_id?: string }
  if (!alertId) return json(400, { error: 'alert_id is required' })
  if (!configureVapid()) return json(500, { error: 'VAPID keys are not configured' })

  const supabase = serviceClient()
  const { data, error } = await supabase.rpc('alert_push_recipients', { p_alert_id: alertId })
  if (error) return json(500, { error: error.message })

  const recipients = (data ?? []) as PushRecipient[]
  const counts = await deliverAll(
    recipients,
    (recipient) => buildPushPayload(alertId, recipient),
    (recipient) => ({ TTL: ttlFor(recipient.level), urgency: urgencyFor(recipient.level) }),
    (recipient, status, httpStatus) =>
      supabase.rpc('record_push_delivery', {
        p_alert_id: alertId,
        p_subscription_id: recipient.subscription_id,
        p_status: status,
        p_http_status: httpStatus,
      }),
  )
  return json(200, { alert_id: alertId, recipients: recipients.length, ...counts })
})
