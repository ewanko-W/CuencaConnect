import { describe, expect, it } from 'vitest'
import { isIosBrowserTab, urlBase64ToUint8Array, vapidPublicKey } from './push'

describe('Web Push helpers', () => {
  it('decodes a base64url VAPID key to bytes', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID_-8'))).toEqual([1, 2, 3, 255, 239])
  })

  it('reads the public VAPID key from the environment (blank means not configured)', () => {
    expect(vapidPublicKey({ VITE_VAPID_PUBLIC_KEY: ' BKey ' })).toBe('BKey')
    expect(vapidPublicKey({ VITE_VAPID_PUBLIC_KEY: '' })).toBeNull()
    expect(vapidPublicKey({})).toBeNull()
  })

  it('detects an iPhone browser tab, where push needs the Home Screen app', () => {
    const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', standalone: false } as unknown as Navigator
    const installed = { ...iphone, standalone: true } as unknown as Navigator
    const android = { userAgent: 'Mozilla/5.0 (Linux; Android 14)' } as Navigator
    expect(isIosBrowserTab(iphone)).toBe(true)
    expect(isIosBrowserTab(installed)).toBe(false)
    expect(isIosBrowserTab(android)).toBe(false)
  })
})
