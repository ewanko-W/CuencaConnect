import { describe, expect, it, vi } from 'vitest'
import type { ReportDraft } from './types'

// Records the storage paths and media rows that sendReport writes.
const uploads: string[] = []
const listed: string[] = []
const rows: { storage_path: string }[] = []

vi.mock('../supabaseClient', () => ({
  readSupabaseConfig: () => null,
  supabase: {
    rpc: async () => ({ data: 'report-1', error: null }),
    storage: {
      from: () => ({
        list: async (folder: string) => {
          listed.push(folder)
          return { data: [], error: null }
        },
        upload: async (path: string) => {
          uploads.push(path)
          return { data: { path }, error: null }
        },
      }),
    },
    from: () => ({
      upsert: async (row: { storage_path: string }) => {
        rows.push(row)
        return { error: null }
      },
    }),
  },
}))

const USER_ID = '50000000-0000-4000-8000-000000000001'
const CLIENT_UUID = 'c2000000-0000-4000-8000-000000000001'

describe('evidence upload paths', () => {
  it("use the report's random client_uuid as the folder, never the user id", async () => {
    const { sendReport } = await import('./api')
    const draft: ReportDraft = {
      clientUuid: CLIENT_UUID,
      userId: USER_ID,
      reportType: 'emergency',
      categories: ['fire'],
      description: 'Smoke behind the market.',
      lat: 13.9,
      lng: 121.05,
      accuracy: 10,
      locationSource: 'gps',
      barangayId: 6,
      photos: [new Blob(['a'], { type: 'image/jpeg' }), new Blob(['b'], { type: 'image/jpeg' })],
      video: null,
      createdAt: '2026-12-15T01:00:00Z',
      attempts: 0,
      lastError: null,
    }
    await sendReport(draft)
    expect(listed).toEqual([CLIENT_UUID])
    expect(uploads).toEqual([`${CLIENT_UUID}/1.jpg`, `${CLIENT_UUID}/2.jpg`])
    expect(rows.map((r) => r.storage_path)).toEqual(uploads)
    for (const path of [...uploads, ...listed]) expect(path).not.toContain(USER_ID)
  })
})
