import { describe, expect, it } from 'vitest'
import {
  buildPushPayload,
  buildReportPushPayload,
  joinNames,
  parseReportPushRequest,
  REPORT_EVENTS,
  REPORT_PUSH_OPTIONS,
  REPORT_PUSH_TEXT,
  reportPushBody,
  type ReportPushRecipient,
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
      kind: 'alert',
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

describe('send-report-push payload', () => {
  const base: ReportPushRecipient = {
    subscription_id: 9,
    endpoint: 'https://push.example.test/r',
    p256dh: 'key',
    auth_key: 'auth',
    language: 'en',
    event: 'routed',
    report_id: 'r-1',
    office_names: ['Bureau of Fire Protection'],
  }

  it('opens the report page, with one tag per report', () => {
    expect(buildReportPushPayload(base)).toEqual({
      kind: 'report_update',
      title: 'Report Update',
      body: 'Your report was sent to Bureau of Fire Protection.',
      lang: 'en',
      tag: 'report-r-1',
      url: '/app/reports/r-1',
    })
    expect(REPORT_PUSH_OPTIONS).toEqual({ TTL: 86400, urgency: 'normal' })
  })

  it('has a text for every event in English and Filipino', () => {
    for (const lang of ['en', 'fil'] as const) {
      expect(REPORT_PUSH_TEXT[lang].title).toBeTruthy()
      for (const event of REPORT_EVENTS) {
        expect(REPORT_PUSH_TEXT[lang].events[event], `${lang}.${event}`).toMatch(/\S/)
        expect(reportPushBody(event, lang, ['MDRRMO'])).not.toContain('{')
      }
    }
    expect(Object.keys(REPORT_PUSH_TEXT.fil.events).sort()).toEqual([...REPORT_EVENTS].sort())
    expect(REPORT_PUSH_TEXT.fil.events.in_progress).not.toBe(REPORT_PUSH_TEXT.en.events.in_progress)
  })

  it('uses the recipient\'s language', () => {
    const payload = buildReportPushPayload({ ...base, language: 'fil', event: 'resolved' })
    expect(payload).toMatchObject({ title: 'Update sa Ulat', body: 'Nalutas na ang iyong ulat.', lang: 'fil' })
    expect(reportPushBody('in_progress', 'en')).toBe('Your report is now in progress.')
  })

  it('joins office names and keeps them as written', () => {
    expect(joinNames(['A'], 'and')).toBe('A')
    expect(joinNames(['A', 'B'], 'and')).toBe('A and B')
    expect(joinNames(['A', 'B', 'C'], 'at')).toBe('A, B at C')
    expect(reportPushBody('routed', 'fil', ['BFP Cuenca', 'MDRRMO'])).toBe('Ipinadala ang iyong ulat sa BFP Cuenca at MDRRMO.')
    expect(reportPushBody('routed', 'en', [])).toBe('Your report was sent to the responsible office.')
    expect(reportPushBody('routed', 'en', ['x'.repeat(400)])).toHaveLength(MAX_BODY_CHARS)
  })

  it('says only "reviewed" for rejected and duplicate reports', () => {
    expect(reportPushBody('rejected', 'en')).toBe('Your report was reviewed. Open the app for details.')
    expect(reportPushBody('duplicate', 'en')).toBe(reportPushBody('rejected', 'en'))
  })

  it('never includes the description, remarks, reasons, or names', () => {
    // Even if a recipient row carried them, they would not reach the payload.
    const leaky = {
      ...base,
      event: 'rejected',
      description: 'Smoke behind the house of Juan dela Cruz',
      remark: 'Called the caretaker at 0917 000 0000',
      review_reason: 'Not within Cuenca',
      return_reason: 'Wrong office',
      display_name: 'Maria Santos',
    } as ReportPushRecipient
    for (const event of REPORT_EVENTS) {
      const text = JSON.stringify(buildReportPushPayload({ ...leaky, event }))
      expect(text).not.toMatch(/Smoke|Juan|caretaker|0917|Not within|Wrong office|Maria/)
    }
  })

  it('accepts only known request kinds', () => {
    const id = '0c6f2a52-6c1e-4d8a-9f0b-1b2c3d4e5f60'
    expect(parseReportPushRequest({ kind: 'status_update', notification_id: id })).toEqual({
      kind: 'status_update',
      notification_id: id,
    })
    expect(parseReportPushRequest({ kind: 'status_update' })).toBeNull()
    expect(parseReportPushRequest({ kind: 'other', notification_id: id })).toBeNull()
    expect(parseReportPushRequest({ kind: 'status_update', notification_id: "x' or 1=1" })).toBeNull()
    expect(parseReportPushRequest(null)).toBeNull()
  })
})
