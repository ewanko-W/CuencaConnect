/// <reference lib="webworker" />
/**
 * CuencaConnect service worker (built by vite-plugin-pwa, injectManifest).
 *
 * - Precaches the app shell so the PWA is installable and opens offline.
 * - Caches OpenStreetMap tiles that were already viewed (bounded, 7 days),
 *   so the report map still shows streets with a weak or no connection.
 * Supabase API requests are cross-origin and deliberately NOT cached (no
 * stale private data on the device). Unsent reports are kept by the app in
 * IndexedDB (src/lib/reports/outbox.ts), not by the service worker.
 */
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { ExpirationPlugin } from 'workbox-expiration'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { CacheFirst } from 'workbox-strategies'

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>
}

void self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()

precacheAndRoute(self.__WB_MANIFEST)

// Single-page app: every navigation is served from the precached shell.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

// OpenStreetMap tiles. Bounded to respect the OSM tile usage policy and the
// phone's storage; tiles are requested with CORS (TileLayer crossOrigin).
registerRoute(
  ({ url }) => url.hostname === 'tile.openstreetmap.org',
  new CacheFirst({
    cacheName: 'osm-tiles',
    plugins: [new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 7 * 24 * 60 * 60, purgeOnQuotaError: true })],
  }),
)

// ---------- Web Push (alerts) ----------
// Payload built by supabase/functions/_shared/pushPayload.ts, already in the
// recipient's language. The service worker never sees a device location.
interface AlertPush {
  title: string
  body: string
  lang?: string
  tag?: string
  url?: string
}

self.addEventListener('push', (event) => {
  let data: AlertPush
  try {
    data = event.data?.json() as AlertPush
  } catch {
    return
  }
  if (!data?.title) return
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      lang: data.lang,
      tag: data.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url ?? '/app/alerts' },
    }),
  )
})

// Opening a notification focuses an open app window or opens the alerts page.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data as { url?: string } | null)?.url ?? '/app/alerts', self.location.origin)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        if (new URL(client.url).origin === url.origin) {
          await client.focus()
          await client.navigate(url.href)
          return
        }
      }
      await self.clients.openWindow(url.href)
    })(),
  )
})
