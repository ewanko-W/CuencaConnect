import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import * as projectsApi from '../lib/civic/projects'
import type { ProjectDetail, ProjectSummary } from '../lib/civic/types'
import { authAs, makeProfile, renderWithAuth } from '../test/renderWithAuth'

vi.mock('../components/map/BaseMap', () => ({
  BaseMap: ({ label }: { label: string }) => <div role="region" aria-label={label} />,
}))
vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, fetchBarangays: vi.fn(async () => [{ id: 6, name: 'Dita' }, { id: 9, name: 'Ibabao' }]) }
})

const BASE: ProjectSummary = {
  id: 'road',
  name: 'Road concreting (simulated)',
  description: 'Concreting of the barangay road.',
  office_id: 5,
  office_name: 'Municipal Engineering Office',
  office_code: 'MEO',
  barangay_id: 6,
  barangay_name: 'Dita',
  lat: 13.91,
  lng: 121.05,
  budget: 2500000,
  fund_source: '20% Development Fund',
  contractor: 'Sample Builders Co. (simulated)',
  start_date: '2026-09-01',
  target_end_date: '2027-01-31',
  actual_end_date: null,
  status: 'ongoing',
  percent_complete: 45,
  is_published: true,
  updated_at: '2026-12-01T00:00:00Z',
  rating_average: 4.2,
  rating_count: 5,
  photo_count: 0,
  cover_path: null,
  is_following: true,
}
const HALL: ProjectSummary = {
  ...BASE,
  id: 'hall',
  name: 'Multi-purpose hall (simulated)',
  barangay_id: null,
  barangay_name: null,
  status: 'planned',
  percent_complete: 0,
  rating_average: null,
  rating_count: 0,
  is_following: false,
}
const LIGHTS: ProjectSummary = { ...BASE, id: 'lights', name: 'Solar streetlights (simulated)', barangay_id: 9, barangay_name: 'Ibabao', status: 'completed', percent_complete: 100, is_following: false }

function detail(p: ProjectSummary): ProjectDetail {
  return {
    ...p,
    photos: [],
    updates: [{ id: 'u1', update_date: '2026-11-20', note: 'Base course laid.', percent_complete: 45, photo_path: null }],
  }
}

vi.mock('../lib/civic/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/projects')>()
  return {
    ...actual,
    fetchProjects: vi.fn(async () => [BASE, HALL, LIGHTS]),
    fetchProject: vi.fn(async (id: string) => detail([BASE, HALL, LIGHTS].find((p) => p.id === id)!)),
    fetchMyRating: vi.fn(async () => null),
    rateProject: vi.fn(async () => {}),
    fetchRatingSummary: vi.fn(async () => ({ average: 4.2, total: 6 })),
    followProject: vi.fn(async () => {}),
    unfollowProject: vi.fn(async () => {}),
  }
})

const verified = () => authAs('resident', { profile: makeProfile('resident', { verification_status: 'approved' }) })
const cardNames = () =>
  within(screen.getByRole('list', { name: 'Projects' }))
    .getAllByRole('link')
    .map((link) => within(link).getByText(/simulated/).textContent)

describe('Project Transparency Board', () => {
  it('lists projects and switches to the map view', async () => {
    renderWithAuth('/app/projects', authAs('resident'))
    await screen.findByText('Road concreting (simulated)')
    expect(cardNames()).toHaveLength(3)
    expect(screen.getByText('Municipality-wide')).toBeInTheDocument()
    const road = screen.getByRole('link', { name: /Road concreting/ })
    expect(within(road).getByText('4.2 out of 5 from 5 ratings')).toBeInTheDocument()
    expect(within(road).getByText('Following')).toBeInTheDocument()
    expect(within(screen.getByRole('link', { name: /Multi-purpose hall/ })).getByText('No ratings yet')).toBeInTheDocument()
    const toggle = screen.getByRole('group', { name: 'View' })
    expect(within(toggle).getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(toggle).getByRole('button', { name: 'Map' }))
    expect(within(toggle).getByRole('button', { name: 'Map' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('region', { name: 'Map of projects' })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Projects' })).not.toBeInTheDocument()
  })

  it('filters by status, barangay, and followed projects', async () => {
    renderWithAuth('/app/projects', authAs('resident'))
    await screen.findByText('Road concreting (simulated)')
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'completed')
    expect(cardNames()).toEqual(['Solar streetlights (simulated)'])
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'all')
    await userEvent.selectOptions(screen.getByLabelText('Barangay'), 'municipal')
    expect(cardNames()).toEqual(['Multi-purpose hall (simulated)'])
    await userEvent.selectOptions(screen.getByLabelText('Barangay'), 'all')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Projects I follow' }))
    expect(cardNames()).toEqual(['Road concreting (simulated)'])
  })

  it('shows the budget, schedule, and updates, and toggles Follow', async () => {
    renderWithAuth('/app/projects/road', authAs('resident'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Road concreting (simulated)' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Progress' })).toHaveAttribute('aria-valuenow', '45')
    expect(screen.getByText(/2,500,000\.00/)).toBeInTheDocument()
    expect(screen.getByText('Sample Builders Co. (simulated)')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Progress updates, newest first' })).getByText('Base course laid.')).toBeInTheDocument()
    const follow = screen.getByRole('button', { name: 'Following' })
    expect(follow).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(follow)
    expect(projectsApi.unfollowProject).toHaveBeenCalledWith('road')
    expect(await screen.findByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('lets a verified resident rate a started project', async () => {
    renderWithAuth('/app/projects/road', verified())
    await userEvent.click(await screen.findByRole('radio', { name: '4 stars' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save rating' }))
    await waitFor(() => expect(projectsApi.rateProject).toHaveBeenCalledWith('road', 4))
    expect(await screen.findByText('Your rating was saved.')).toBeInTheDocument()
    expect(screen.getByText('4.2 out of 5 from 6 ratings', { exact: false })).toBeInTheDocument()
  })

  it('asks unverified residents to verify, and keeps planned projects closed', async () => {
    const { unmount } = renderWithAuth('/app/projects/road', authAs('resident'))
    expect(await screen.findByText(/Only ID-verified residents can rate projects/)).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    unmount()
    renderWithAuth('/app/projects/hall', verified())
    expect(await screen.findByText('Ratings open when work starts.')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })
})
