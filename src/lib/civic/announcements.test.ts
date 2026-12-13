import { describe, expect, it } from 'vitest'
import {
  announcementInput,
  announcementRow,
  EMPTY_ANNOUNCEMENT,
  filterByCategory,
  fromLocalInput,
  sortFeed,
  toLocalInput,
  validateAnnouncement,
} from './announcements'
import type { Announcement } from './types'

function post(overrides: Partial<Announcement>): Announcement {
  return {
    id: 'a',
    title: 'Title',
    body: 'Body',
    category: 'news',
    image_path: null,
    event_date: null,
    target_barangay_ids: [],
    is_pinned: false,
    status: 'published',
    published_at: '2026-12-01T00:00:00Z',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

describe('news feed order and filter', () => {
  it('puts pinned posts first, then the newest', () => {
    const feed = sortFeed([
      post({ id: 'old', published_at: '2026-11-01T00:00:00Z' }),
      post({ id: 'new', published_at: '2026-12-03T00:00:00Z' }),
      post({ id: 'pinned-old', is_pinned: true, published_at: '2026-10-01T00:00:00Z' }),
    ])
    expect(feed.map((p) => p.id)).toEqual(['pinned-old', 'new', 'old'])
  })

  it('filters by category, or keeps every post for "all"', () => {
    const items = [post({ id: '1', category: 'event' }), post({ id: '2', category: 'ordinance' })]
    expect(filterByCategory(items, 'event').map((p) => p.id)).toEqual(['1'])
    expect(filterByCategory(items, 'all')).toHaveLength(2)
  })
})

describe('announcement form', () => {
  const valid = { ...EMPTY_ANNOUNCEMENT, title: 'Clean-up day', body: 'Join us at the plaza.' }

  it('accepts a complete post', () => {
    expect(validateAnnouncement(valid, 'published')).toBeNull()
  })

  it.each([
    [{ title: 'Hi' }, 'The title needs 3 to 150 characters.'],
    [{ body: '   ' }, 'Write the text of the post (up to 5,000 characters).'],
    [{ allBarangays: false, targetBarangayIds: [] }, 'Choose at least one barangay, or show the post to all barangays.'],
    [{ eventDate: 'not a date' }, 'Enter a valid event date and time.'],
  ])('rejects %o', (change, message) => {
    expect(validateAnnouncement({ ...valid, ...change }, 'published')).toBe(message)
  })

  it('allows pinning only when publishing', () => {
    expect(validateAnnouncement({ ...valid, isPinned: true }, 'draft')).toBe('Only published posts can be pinned.')
    expect(validateAnnouncement({ ...valid, isPinned: true }, 'published')).toBeNull()
  })

  it('writes an empty target list for all barangays and sorted ids otherwise', () => {
    expect(announcementRow({ ...valid, targetBarangayIds: [9, 6] }, 'published').target_barangay_ids).toEqual([])
    expect(announcementRow({ ...valid, allBarangays: false, targetBarangayIds: [9, 6] }, 'published').target_barangay_ids).toEqual([6, 9])
  })

  it('never writes a pinned draft', () => {
    expect(announcementRow({ ...valid, isPinned: true }, 'draft').is_pinned).toBe(false)
  })

  it('reads the event date as Philippine time and back', () => {
    expect(fromLocalInput('2026-12-15T08:00').toISOString()).toBe('2026-12-15T00:00:00.000Z')
    expect(announcementRow({ ...valid, eventDate: '2026-12-15T08:00' }, 'published').event_date).toBe('2026-12-15T00:00:00.000Z')
    expect(toLocalInput('2026-12-15T00:00:00Z')).toBe('2026-12-15T08:00')
  })

  it('loads an existing post into the form', () => {
    const input = announcementInput(post({ target_barangay_ids: [6], event_date: '2026-12-15T00:00:00Z', is_pinned: true }))
    expect(input).toMatchObject({ allBarangays: false, targetBarangayIds: [6], eventDate: '2026-12-15T08:00', isPinned: true })
  })
})
