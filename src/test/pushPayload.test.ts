import { describe, expect, it } from 'vitest'
import {
  barangayLabel,
  buildCriticalPushPayload,
  CRITICAL_PUSH_OPTIONS,
  criticalPushTitle,
  REPORT_CATEGORIES,
  type CriticalPushRecipient,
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
  buildVerificationPushPayload,
  VERIFICATION_EVENTS,
  VERIFICATION_PUSH_OPTIONS,
  type VerificationPushRecipient,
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

describe('send-report-push critical report payload', () => {
  const admin: CriticalPushRecipient = {
    subscription_id: 21,
    endpoint: 'https://push.example.test/admin',
    p256dh: 'key',
    auth_key: 'auth',
    language: 'en',
    report_id: '0c6f2a52-6c1e-4d8a-9f0b-1b2c3d4e5f60',
    main_category: 'fire',
    barangay_name: 'Dita',
  }

  it('names only the category and barangay, and opens the Command Center', () => {
    expect(buildCriticalPushPayload(admin)).toEqual({
      kind: 'critical_report',
      title: 'Critical Report: Fire, Barangay Dita',
      body: 'Open the Command Center to review it.',
      lang: 'en',
      tag: `critical-${admin.report_id}`,
      url: `/admin/command/${admin.report_id}`,
      requireInteraction: true,
    })
    expect(CRITICAL_PUSH_OPTIONS).toEqual({ TTL: 3600, urgency: 'high' })
  })

  it('uses Filipino text and category names for Filipino admins', () => {
    const payload = buildCriticalPushPayload({ ...admin, language: 'fil', main_category: 'utilities' })
    expect(payload.title).toBe('Kritikal na Ulat: Ilaw sa Kalye at Pampublikong Serbisyo, Barangay Dita')
    expect(payload.body).toBe('Buksan ang Command Center para suriin ito.')
    expect(payload.lang).toBe('fil')
  })

  it('has an English and a Filipino name for every category', () => {
    for (const category of REPORT_CATEGORIES) {
      expect(REPORT_PUSH_TEXT.en.critical.categories[category]).toBeTruthy()
      expect(REPORT_PUSH_TEXT.fil.critical.categories[category]).toBeTruthy()
    }
  })

  it('does not repeat "Barangay" and handles a missing barangay', () => {
    expect(barangayLabel('Barangay 1 (Poblacion)', 'en')).toBe('Barangay 1 (Poblacion)')
    expect(barangayLabel('  ', 'en')).toBe('')
    expect(criticalPushTitle('flood', null, 'en')).toBe('Critical Report: Flood or Landslide')
    expect(criticalPushTitle(null, 'Dita', 'fil')).toBe('Kritikal na Ulat: Iba pang Emergency, Barangay Dita')
  })

  it('never includes the description, media, or the reporter', () => {
    const leaky = {
      ...admin,
      description: 'Smoke from the house of Juan near the chapel',
      reporter_id: 'c1000000-0000-4000-8000-000000000001',
      display_name: 'Maria Santos',
      photo_paths: ['reports/x/photo.jpg'],
    } as CriticalPushRecipient
    const text = JSON.stringify(buildCriticalPushPayload(leaky))
    expect(text).not.toMatch(/Smoke|Juan|chapel|Maria|c1000000|photo/)
  })

  it('accepts a critical report request with a report id only', () => {
    const id = admin.report_id
    expect(parseReportPushRequest({ kind: 'critical_report', report_id: id })).toEqual({
      kind: 'critical_report',
      report_id: id,
    })
    expect(parseReportPushRequest({ kind: 'critical_report', notification_id: id })).toBeNull()
    expect(parseReportPushRequest({ kind: 'critical_report', report_id: 'not-a-uuid-but-thirty-six-chars-long' })).toBeNull()
  })
})

describe('send-report-push ID verification payload', () => {
  const base: VerificationPushRecipient = {
    subscription_id: 3,
    endpoint: 'https://push.example.test/v',
    p256dh: 'key',
    auth_key: 'auth',
    language: 'en',
    event: 'approved',
  }

  it('opens the verification page, with one tag for every decision', () => {
    expect(buildVerificationPushPayload(base)).toEqual({
      kind: 'verification_update',
      title: 'ID Verification',
      body: 'Your ID was approved. You can now send reports and vote.',
      lang: 'en',
      tag: 'verification',
      url: '/app/verify',
    })
    expect(VERIFICATION_PUSH_OPTIONS).toEqual({ TTL: 259200, urgency: 'normal' })
  })

  it('has both decisions in English and Filipino, and never a reason', () => {
    for (const lang of ['en', 'fil'] as const) {
      for (const event of VERIFICATION_EVENTS) {
        const payload = buildVerificationPushPayload({ ...base, language: lang, event })
        expect(payload.title).toBe(REPORT_PUSH_TEXT[lang].verification.title)
        expect(payload.body).toMatch(/\S/)
        expect(payload.body).not.toContain('{')
      }
    }
    expect(buildVerificationPushPayload({ ...base, language: 'fil', event: 'rejected' })).toMatchObject({
      title: 'Pagpapatunay ng ID',
      lang: 'fil',
    })
    // The payload is built from the event and language only.
    const withExtra = { ...base, event: 'rejected', rejection_reason: 'Blurred photo of Juan' } as VerificationPushRecipient
    expect(JSON.stringify(buildVerificationPushPayload(withExtra))).not.toContain('Juan')
  })

  it('accepts the verification request kind', () => {
    const id = '7d7f6a8e-9a4b-4c8d-8e2f-0a1b2c3d4e5f'
    expect(parseReportPushRequest({ kind: 'verification', notification_id: id })).toEqual({
      kind: 'verification',
      notification_id: id,
    })
    expect(parseReportPushRequest({ kind: 'verification', notification_id: 'x' })).toBeNull()
  })
})
