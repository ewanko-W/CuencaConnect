import { describe, expect, it } from 'vitest'
import {
  buildPushPayload,
  deliveryStatus,
  isAuthorized,
  MAX_BODY_CHARS,
  ttlFor,
  urgencyFor,
  type PushRecipient,
} from '../../supabase/functions/_shared/pushPayload'

// Logic of the send-alert-push Edge Function (supabase/functions), tested here
// because this environment has no Deno.
const recipient: PushRecipient = {
  subscription_id: 7,
  endpoint: 'https://push.example.test/abc',
  p256dh: 'key',
  auth_key: 'auth',
  language: 'fil',
  title: 'Babala sa baha',
  body: 'Maghanda sa paglikas.',
  level: 'warning',
}

describe('send-alert-push payload', () => {
  it('sends the text already chosen in the recipient\'s language, with a tag per alert', () => {
    expect(buildPushPayload('a1', recipient)).toEqual({
      title: 'Babala sa baha',
      body: 'Maghanda sa paglikas.',
      lang: 'fil',
      tag: 'alert-a1',
      url: '/app/alerts',
      level: 'warning',
    })
  })

  it('shortens long messages to keep the payload small', () => {
    const body = buildPushPayload('a1', { ...recipient, body: 'x'.repeat(1000) }).body
    expect(body).toHaveLength(MAX_BODY_CHARS)
    expect(body.endsWith('…')).toBe(true)
  })

  it('uses high urgency for warnings and emergencies', () => {
    expect(urgencyFor('advisory')).toBe('normal')
    expect(urgencyFor('warning')).toBe('high')
    expect(urgencyFor('emergency')).toBe('high')
    expect(ttlFor('emergency')).toBeLessThan(ttlFor('advisory'))
  })

  it('treats 404 and 410 as gone (the subscription is removed)', () => {
    expect(deliveryStatus(201)).toBe('sent')
    expect(deliveryStatus(410)).toBe('gone')
    expect(deliveryStatus(404)).toBe('gone')
    expect(deliveryStatus(429)).toBe('failed')
    expect(deliveryStatus(undefined)).toBe('failed')
  })

  it('accepts only the shared secret from the database trigger', () => {
    expect(isAuthorized('s3cret', 's3cret')).toBe(true)
    expect(isAuthorized('s3creT', 's3cret')).toBe(false)
    expect(isAuthorized(null, 's3cret')).toBe(false)
    expect(isAuthorized('s3cret', undefined)).toBe(false)
  })
})
