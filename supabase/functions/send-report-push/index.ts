// Edge Function: Web Push for reports. Two request kinds:
//
// 1. "status_update": tells a resident that their report's status changed.
// Called by the report_notifications insert trigger
// (public.notify_report_push, through pg_net) with
// {"kind": "status_update", "notification_id": "..."} and the
// x-alert-push-secret header (the same ALERT_PUSH_SECRET as alerts). The
// reporter's subscriptions and language come from
// public.report_push_recipients (empty when they turned report updates
// off); each attempt is logged with public.record_report_push_delivery.
//
// The text is a fixed template in the recipient's language: it never
// contains the description, remarks, reasons, or names (lock screens are
// visible to others). One tag per report, so a newer update replaces the
// older notification.
//
// 2. "critical_report": alerts every active admin that a report is critical.
// Called by the reports triggers (public.notify_critical_report_push) with
// {"kind": "critical_report", "report_id": "..."}. Recipients come from
// public.critical_push_recipients (admins only); attempts are logged with
// public.record_critical_push_delivery. The title names only the main
// category and the barangay ("Critical Report: Fire, Barangay Dita"); the
// notification opens /admin/command/:id and stays until the admin acts.
//
// 3. "verification": tells a resident that an admin approved or rejected
// their ID. Called by the verification_notifications insert trigger
// (public.notify_verification_push) with {"kind": "verification",
// "notification_id": "..."}. Recipients come from
// public.verification_push_recipients; attempts are logged with
// public.record_verification_push_delivery. The text never includes the
// rejection reason; the notification opens /app/verify.
//
// New request kinds are added to the switch below.
import {
  buildCriticalPushPayload,
  buildReportPushPayload,
  buildVerificationPushPayload,
  CRITICAL_PUSH_OPTIONS,
  parseReportPushRequest,
  REPORT_PUSH_OPTIONS,
  VERIFICATION_PUSH_OPTIONS,
  type CriticalPushRecipient,
  type ReportPushRecipient,
  type VerificationPushRecipient,
} from '../_shared/pushPayload.ts'
import { configureVapid, deliverAll, json, rejectRequest, serviceClient } from '../_shared/webPush.ts'

Deno.serve(async (req) => {
  const rejected = rejectRequest(req)
  if (rejected) return rejected

  const request = parseReportPushRequest(await req.json().catch(() => null))
  if (!request) return json(400, { error: 'unknown request' })
  if (!configureVapid()) return json(500, { error: 'VAPID keys are not configured' })
  const supabase = serviceClient()

  switch (request.kind) {
    case 'status_update': {
      const notificationId = request.notification_id
      const { data, error } = await supabase.rpc('report_push_recipients', { p_notification_id: notificationId })
      if (error) return json(500, { error: error.message })
      const recipients = (data ?? []) as ReportPushRecipient[]
      const counts = await deliverAll(
        recipients,
        buildReportPushPayload,
        () => REPORT_PUSH_OPTIONS,
        (recipient, status, httpStatus) =>
          supabase.rpc('record_report_push_delivery', {
            p_notification_id: notificationId,
            p_subscription_id: recipient.subscription_id,
            p_status: status,
            p_http_status: httpStatus,
          }),
      )
      return json(200, { kind: request.kind, recipients: recipients.length, ...counts })
    }
    case 'critical_report': {
      const reportId = request.report_id
      const { data, error } = await supabase.rpc('critical_push_recipients', { p_report_id: reportId })
      if (error) return json(500, { error: error.message })
      const recipients = (data ?? []) as CriticalPushRecipient[]
      const counts = await deliverAll(
        recipients,
        buildCriticalPushPayload,
        () => CRITICAL_PUSH_OPTIONS,
        (recipient, status, httpStatus) =>
          supabase.rpc('record_critical_push_delivery', {
            p_report_id: reportId,
            p_subscription_id: recipient.subscription_id,
            p_status: status,
            p_http_status: httpStatus,
          }),
      )
      return json(200, { kind: request.kind, recipients: recipients.length, ...counts })
    }
    case 'verification': {
      const notificationId = request.notification_id
      const { data, error } = await supabase.rpc('verification_push_recipients', { p_notification_id: notificationId })
      if (error) return json(500, { error: error.message })
      const recipients = (data ?? []) as VerificationPushRecipient[]
      const counts = await deliverAll(
        recipients,
        buildVerificationPushPayload,
        () => VERIFICATION_PUSH_OPTIONS,
        (recipient, status, httpStatus) =>
          supabase.rpc('record_verification_push_delivery', {
            p_notification_id: notificationId,
            p_subscription_id: recipient.subscription_id,
            p_status: status,
            p_http_status: httpStatus,
          }),
      )
      return json(200, { kind: request.kind, recipients: recipients.length, ...counts })
    }
  }
})
