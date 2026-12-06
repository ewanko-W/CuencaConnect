/**
 * Turns a Web Push payload into a notification (used by the service
 * worker). Payloads are built by supabase/functions/_shared/pushPayload.ts,
 * already in the recipient's language:
 *   - alerts (kind "alert", or no kind from older senders) open /app/alerts;
 *   - report updates (kind "report_update") open the report page, and a
 *     newer update for the same report replaces the older notification
 *     (same tag) and alerts again (renotify).
 * Kept free of service worker globals so Vitest can test it.
 */
export interface PushData {
  kind?: 'alert' | 'report_update'
  title?: string
  body?: string
  lang?: string
  tag?: string
  url?: string
}

export interface NotificationSpec {
  title: string
  options: NotificationOptions & { renotify?: boolean; data: { url: string } }
}

const ICON = '/icons/icon-192.png'

/** Only same-app paths are opened, never another site. */
function safeUrl(url: unknown, fallback: string): string {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : fallback
}

export function notificationFromPush(data: PushData | null | undefined): NotificationSpec | null {
  if (!data || typeof data.title !== 'string' || !data.title) return null
  const report = data.kind === 'report_update'
  return {
    title: data.title,
    options: {
      body: data.body,
      lang: data.lang,
      tag: data.tag,
      icon: ICON,
      badge: ICON,
      ...(report && data.tag ? { renotify: true } : {}),
      data: { url: safeUrl(data.url, report ? '/app/reports' : '/app/alerts') },
    },
  }
}
