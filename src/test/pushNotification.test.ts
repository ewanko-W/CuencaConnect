import { describe, expect, it } from 'vitest'
import { notificationFromPush } from '../sw/pushNotification'

// The service worker's push handler (src/sw/service-worker.ts) uses this module.
describe('notificationFromPush', () => {
  it('shows alerts as before and opens the alerts page', () => {
    expect(
      notificationFromPush({ kind: 'alert', title: 'Flood warning', body: 'Prepare.', lang: 'en', tag: 'alert-1', url: '/app/alerts' }),
    ).toEqual({
      title: 'Flood warning',
      options: {
        body: 'Prepare.',
        lang: 'en',
        tag: 'alert-1',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { url: '/app/alerts' },
      },
    })
    expect(notificationFromPush({ title: 'Old sender' })?.options.data.url).toBe('/app/alerts')
  })

  it('opens the report page and replaces the older update for the same report', () => {
    const spec = notificationFromPush({
      kind: 'report_update',
      title: 'Report Update',
      body: 'Your report was resolved.',
      lang: 'en',
      tag: 'report-r1',
      url: '/app/reports/r1',
    })
    expect(spec?.options).toMatchObject({ tag: 'report-r1', renotify: true, data: { url: '/app/reports/r1' } })
  })

  it('opens the verification page for ID decisions and replaces the older one', () => {
    const spec = notificationFromPush({
      kind: 'verification_update',
      title: 'ID Verification',
      body: 'Your ID was approved. You can now send reports and vote.',
      lang: 'en',
      tag: 'verification',
      url: '/app/verify',
    })
    expect(spec?.options).toMatchObject({ tag: 'verification', renotify: true, data: { url: '/app/verify' } })
    expect(spec?.options.requireInteraction).toBeUndefined()
    expect(notificationFromPush({ kind: 'verification_update', title: 'ID', url: 'https://evil.test' })?.options.data.url).toBe(
      '/app/verify',
    )
  })

  it('keeps critical report notifications on screen and opens the Command Center', () => {
    const spec = notificationFromPush({
      kind: 'critical_report',
      title: 'Critical Report: Fire, Barangay Dita',
      body: 'Open the Command Center to review it.',
      lang: 'en',
      tag: 'critical-r1',
      url: '/admin/command/r1',
    })
    expect(spec?.options).toMatchObject({
      tag: 'critical-r1',
      renotify: true,
      requireInteraction: true,
      data: { url: '/admin/command/r1' },
    })
    expect(notificationFromPush({ kind: 'critical_report', title: 'x', url: 'https://evil.example' })?.options.data.url).toBe(
      '/admin/command',
    )
    expect(notificationFromPush({ kind: 'alert', title: 'x' })?.options.requireInteraction).toBeUndefined()
  })

  it('never opens another site and ignores payloads without a title', () => {
    expect(notificationFromPush({ kind: 'report_update', title: 'x', url: 'https://evil.example' })?.options.data.url).toBe(
      '/app/reports',
    )
    expect(notificationFromPush({ title: 'x', url: '//evil.example' })?.options.data.url).toBe('/app/alerts')
    expect(notificationFromPush({ body: 'no title' })).toBeNull()
    expect(notificationFromPush(null)).toBeNull()
  })
})
