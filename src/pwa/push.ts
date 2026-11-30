import { supabase } from '../lib/supabaseClient'

/**
 * Web Push in the browser. Turning push on asks for notification
 * permission, subscribes this browser with the public VAPID key, and saves
 * the subscription (save_push_subscription). Turning it off unsubscribes
 * and deletes it. No location is ever part of a subscription.
 */
export type PushSupport = 'supported' | 'unsupported' | 'ios-needs-install' | 'not-configured'

export function vapidPublicKey(env: Record<string, string | undefined> = import.meta.env): string | null {
  return env.VITE_VAPID_PUBLIC_KEY?.trim() || null
}

/** iPhones and iPads allow Web Push only for apps added to the Home Screen. */
export function isIosBrowserTab(nav: Navigator = navigator): boolean {
  const ios = /iPad|iPhone|iPod/.test(nav.userAgent)
  const standalone =
    (nav as Navigator & { standalone?: boolean }).standalone === true ||
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches)
  return ios && !standalone
}

export function pushSupport(): PushSupport {
  if (!vapidPublicKey() || !supabase) return 'not-configured'
  if (isIosBrowserTab()) return 'ios-needs-install'
  const ok = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  return ok ? 'supported' : 'unsupported'
}

/** VAPID keys are base64url; the Push API needs the raw bytes. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

async function registration(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.ready
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null
  return (await registration()).pushManager.getSubscription()
}

export type EnableResult = 'enabled' | 'denied'

export async function enablePush(): Promise<EnableResult> {
  const key = vapidPublicKey()
  if (!key || !supabase) throw new Error('Web Push is not configured')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  const reg = await registration()
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }))
  const json = subscription.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: json.keys?.p256dh ?? '',
    p_auth: json.keys?.auth ?? '',
  })
  if (error) throw new Error(error.message)
  return 'enabled'
}

export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  if (supabase) {
    const { error } = await supabase.rpc('delete_push_subscription', { p_endpoint: subscription.endpoint })
    if (error) throw new Error(error.message)
  }
  await subscription.unsubscribe()
}
