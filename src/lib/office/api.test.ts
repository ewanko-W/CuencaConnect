import { beforeEach, describe, expect, it, vi } from 'vitest'

// A minimal Supabase stand-in that records what the office API asks for.
const calls = { select: '' as string, rpc: [] as { fn: string; args: unknown }[] }
const REPORTER_ID = '50000000-0000-4000-8000-000000000001'

vi.mock('../supabaseClient', () => {
  const reportRow = {
    id: 'r1',
    categories: ['fire'],
    description: 'Smoke behind the market.',
    status: 'routed',
    is_critical: false,
    created_at: '2026-12-01T01:00:00Z',
    lat: 13.9,
    lng: 121.05,
    location_source: 'gps',
    confirm_count: 0,
    dispute_count: 0,
    community_status: 'pending',
    barangay: { name: 'Dita' },
    routes: [],
    report_status_history: [],
    report_media: [{ storage_path: 'c2000000-0000-4000-8000-000000000001/1.jpg', media_type: 'photo', duration_seconds: null }],
    report_route_history: [],
  }
  const query = {
    select: (cols: string) => {
      calls.select = cols
      return query
    },
    eq: () => query,
    single: async () => ({ data: reportRow, error: null }),
  }
  const storageBucket = {
    createSignedUrls: async (paths: string[]) => ({
      data: paths.map((p) => ({ signedUrl: `https://example.test/object/sign/report-media/${p}?token=t` })),
      error: null,
    }),
    createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://example.test/${p}` }, error: null }),
  }
  return {
    supabase: {
      from: () => query,
      rpc: async (fn: string, args: unknown) => {
        calls.rpc.push({ fn, args })
        return { data: [], error: null }
      },
      storage: { from: () => storageBucket },
    },
  }
})

beforeEach(() => {
  calls.select = ''
  calls.rpc = []
})

describe('office report detail query', () => {
  it('never asks for the reporter', async () => {
    const { fetchOfficeReport } = await import('./api')
    await fetchOfficeReport('r1')
    const cols = calls.select.replace(/\s+/g, ' ')
    expect(cols).not.toMatch(/reporter/i)
    expect(cols).not.toMatch(/uploaded_by|display_name.*phone|\bphone\b/)
    // The only profile embed is the route history actor (an admin or staff
    // member), which RLS hides from office staff anyway.
    expect(cols.match(/profiles/g)).toEqual(['profiles'])
    expect(cols).toMatch(/actor:profiles \(display_name\)/)
  })

  it('returns no reporter fields, and evidence URLs carry no user id', async () => {
    const { fetchOfficeReport } = await import('./api')
    const report = await fetchOfficeReport('r1')
    const json = JSON.stringify(report)
    expect(json).not.toMatch(/reporter|uploaded_by|phone/i)
    expect(json).not.toContain(REPORTER_ID)
    expect(report.photoUrls).toEqual([
      'https://example.test/object/sign/report-media/c2000000-0000-4000-8000-000000000001/1.jpg?token=t',
    ])
  })

  it('office_reports() is called with filters only', async () => {
    const { fetchOfficeReports } = await import('./api')
    await fetchOfficeReports({ status: '', category: '', from: '', to: '' })
    expect(calls.rpc).toEqual([{ fn: 'office_reports', args: { p_status: null, p_category: null, p_from: null, p_to: null } }])
  })
})
