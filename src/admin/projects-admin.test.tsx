import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as civicMedia from '../lib/civic/civicMedia'
import * as projectsApi from '../lib/civic/projects'
import type { ProjectDetail } from '../lib/civic/types'
import { authAs, renderWithAuth } from '../test/renderWithAuth'

// The real picker needs Leaflet; this stand-in sets a point inside Cuenca.
vi.mock('../components/map/LocationPicker', () => ({
  LocationPicker: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 13.91, lng: 121.05 })}>
      Place pin
    </button>
  ),
}))
vi.mock('../lib/auth/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth/api')>()
  return { ...actual, fetchBarangays: vi.fn(async () => [{ id: 6, name: 'Dita' }]) }
})
vi.mock('../lib/civic/services', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/services')>()
  return {
    ...actual,
    fetchCharterOffices: vi.fn(async () => [
      { id: 5, code: 'MEO', name: 'Municipal Engineering Office', hotline: null, contact_info: null, office_hours: null, contact_numbers: [] },
    ]),
  }
})
vi.mock('../lib/civic/civicMedia', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/civicMedia')>()
  return { ...actual, uploadCivicImage: vi.fn(async () => 'projects/new-photo.jpg'), removeCivicImage: vi.fn(async () => {}) }
})

const PROJECT: ProjectDetail = {
  id: 'p1',
  name: 'Drainage canal (simulated)',
  description: 'Drainage canal along the national road.',
  office_id: 5,
  office_name: 'Municipal Engineering Office',
  office_code: 'MEO',
  barangay_id: 6,
  barangay_name: 'Dita',
  lat: 13.91,
  lng: 121.05,
  budget: 800000,
  fund_source: null,
  contractor: null,
  start_date: '2026-10-01',
  target_end_date: null,
  actual_end_date: null,
  status: 'ongoing',
  percent_complete: 30,
  is_published: false,
  updated_at: '2026-12-01T00:00:00Z',
  rating_average: null,
  rating_count: 0,
  photo_count: 0,
  cover_path: null,
  is_following: false,
  photos: [],
  updates: [],
}
const photos = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `ph${i}`, storage_path: `projects/p${i}.jpg`, caption: null, sort_order: i }))

vi.mock('../lib/civic/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/civic/projects')>()
  return {
    ...actual,
    fetchProjects: vi.fn(async () => [PROJECT, { ...PROJECT, id: 'p2', name: 'Health center repair (simulated)', is_published: true }]),
    fetchProject: vi.fn(async () => PROJECT),
    saveProject: vi.fn(async () => 'p-new'),
    addProjectUpdate: vi.fn(async () => {}),
    addProjectPhoto: vi.fn(async () => {}),
    deleteProject: vi.fn(async () => {}),
  }
})

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  vi.mocked(projectsApi.fetchProject).mockImplementation(async () => PROJECT)
})

describe('admin projects', () => {
  it('lists drafts and published projects with a publication filter', async () => {
    renderWithAuth('/admin/projects', authAs('admin'))
    const list = await screen.findByRole('list', { name: 'Projects' })
    await within(list).findByText('Drainage canal (simulated)')
    await userEvent.click(within(screen.getByRole('group', { name: 'Filter by publication' })).getByRole('button', { name: 'Published' }))
    expect(within(list).queryByText('Drainage canal (simulated)')).not.toBeInTheDocument()
    expect(within(list).getByRole('link', { name: 'Edit Health center repair (simulated)' })).toHaveAttribute('href', '/admin/projects/p2')
  })

  it('validates a new project, then saves it with its map location', async () => {
    const { router } = renderWithAuth('/admin/projects/new', authAs('admin'))
    expect(await screen.findByText(/Save the project first/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Project name'), 'Covered court (simulated)')
    await userEvent.type(screen.getByLabelText('Description'), 'A covered court for the barangay.')
    await userEvent.selectOptions(await screen.findByLabelText('Implementing office'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Set the project location on the map.')
    expect(projectsApi.saveProject).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Place pin' }))
    expect(screen.getByText('Pin at 13.91000, 121.05000')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save project' }))
    await waitFor(() =>
      expect(projectsApi.saveProject).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Covered court (simulated)', officeId: 5, lat: 13.91, lng: 121.05, barangayId: null }),
        null,
      ),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/projects/p-new'))
    expect(await screen.findByText('The project was saved.')).toBeInTheDocument()
  })

  it('adds a progress update after checking the percentage', async () => {
    renderWithAuth('/admin/projects/p1', authAs('admin'))
    const form = await screen.findByRole('form', { name: 'Add progress update' })
    const percent = within(form).getByLabelText('Progress (0 to 100%)')
    expect(percent).toHaveValue('30')
    await userEvent.type(within(form).getByLabelText('What was done'), 'Excavation finished.')
    await userEvent.clear(percent)
    await userEvent.type(percent, '120')
    await userEvent.click(within(form).getByRole('button', { name: 'Add progress update' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('0 to 100')
    await userEvent.clear(percent)
    await userEvent.type(percent, '55')
    await userEvent.click(within(form).getByRole('button', { name: 'Add progress update' }))
    await waitFor(() =>
      expect(projectsApi.addProjectUpdate).toHaveBeenCalledWith('p1', expect.objectContaining({ note: 'Excavation finished.', percent: '55' })),
    )
    expect(await screen.findByText('The progress update was added.')).toBeInTheDocument()
  })

  it('uploads a photo and hides the upload at the limit of 10', async () => {
    vi.mocked(projectsApi.fetchProject).mockImplementation(async () => ({ ...PROJECT, photos: photos(2) }))
    const { unmount } = renderWithAuth('/admin/projects/p1', authAs('admin'))
    expect(await screen.findByText('2 of 10 photos')).toBeInTheDocument()
    const file = new File(['x'], 'site.jpg', { type: 'image/jpeg' })
    await userEvent.upload(screen.getByLabelText('Add a photo'), file)
    await waitFor(() => expect(projectsApi.addProjectPhoto).toHaveBeenCalledWith('p1', 'projects/new-photo.jpg', '', 2))
    expect(civicMedia.uploadCivicImage).toHaveBeenCalledWith('projects', file)
    unmount()

    vi.mocked(projectsApi.fetchProject).mockImplementation(async () => ({ ...PROJECT, photos: photos(10) }))
    renderWithAuth('/admin/projects/p1', authAs('admin'))
    expect(await screen.findByText('10 of 10 photos')).toBeInTheDocument()
    expect(screen.getByText(/maximum of 10 photos/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Add a photo')).not.toBeInTheDocument()
  })
})
