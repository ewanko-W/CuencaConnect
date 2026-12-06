import { describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { formatPeso } from '../format'
import {
  NO_PROJECT_FILTERS,
  canRate,
  clampPercent,
  emptyProject,
  filterProjects,
  projectRow,
  sortProjects,
  todayInManila,
  validateProject,
  validateUpdate,
} from './projects'
import type { ProjectInput, ProjectSummary } from './types'

function project(overrides: Partial<ProjectSummary>): ProjectSummary {
  return {
    id: 'p',
    name: 'Project',
    description: 'A sample project.',
    office_id: 5,
    office_name: 'Municipal Engineering Office',
    office_code: 'MEO',
    barangay_id: 6,
    barangay_name: 'Dita',
    lat: 13.91,
    lng: 121.05,
    budget: 1000,
    fund_source: null,
    contractor: null,
    start_date: null,
    target_end_date: null,
    actual_end_date: null,
    status: 'ongoing',
    percent_complete: 40,
    is_published: true,
    updated_at: '2026-12-01T00:00:00Z',
    rating_average: null,
    rating_count: 0,
    photo_count: 0,
    cover_path: null,
    is_following: false,
    ...overrides,
  }
}

const valid: ProjectInput = {
  ...emptyProject(),
  name: 'Road concreting',
  description: 'Concreting of the barangay road.',
  officeId: 5,
  lat: 13.91,
  lng: 121.05,
}

describe('project display helpers', () => {
  it('formats pesos and clamps progress', async () => {
    expect(formatPeso(1500000)).toMatch(/1,500,000\.00/)
    expect(formatPeso(null)).toBe('')
    expect(clampPercent(140)).toBe(100)
    expect(clampPercent(-3)).toBe(0)
    expect(clampPercent(Number.NaN)).toBe(0)
    expect(i18n.t('resident.projects.progress', { percent: 45 })).toBe('45% complete')
  })

  it('opens ratings only once work has started', () => {
    expect(canRate('planned')).toBe(false)
    expect(canRate('ongoing')).toBe(true)
    expect(canRate('delayed')).toBe(true)
    expect(canRate('completed')).toBe(true)
  })

  it('lists delayed projects first, then ongoing, planned, completed', () => {
    const sorted = sortProjects([
      project({ id: 'c', name: 'C', status: 'completed' }),
      project({ id: 'p', name: 'P', status: 'planned' }),
      project({ id: 'o2', name: 'B', status: 'ongoing' }),
      project({ id: 'o1', name: 'A', status: 'ongoing' }),
      project({ id: 'd', name: 'D', status: 'delayed' }),
    ])
    expect(sorted.map((p) => p.id)).toEqual(['d', 'o1', 'o2', 'p', 'c'])
  })

  it('filters by status, barangay (or municipality-wide), and follows', () => {
    const items = [
      project({ id: 'a', status: 'ongoing', barangay_id: 6, is_following: true }),
      project({ id: 'b', status: 'completed', barangay_id: 9 }),
      project({ id: 'c', status: 'ongoing', barangay_id: null }),
    ]
    const ids = (f: Partial<typeof NO_PROJECT_FILTERS>) => filterProjects(items, { ...NO_PROJECT_FILTERS, ...f }).map((p) => p.id)
    expect(ids({})).toEqual(['a', 'b', 'c'])
    expect(ids({ status: 'ongoing' })).toEqual(['a', 'c'])
    expect(ids({ barangay: 9 })).toEqual(['b'])
    expect(ids({ barangay: 'municipal' })).toEqual(['c'])
    expect(ids({ followingOnly: true })).toEqual(['a'])
  })
})

describe('project form', () => {
  it('accepts a complete project and builds its row', () => {
    expect(validateProject(valid)).toBeNull()
    expect(projectRow({ ...valid, budget: '1,500,000.50', fundSource: '  ', startDate: '2026-01-01' })).toMatchObject({
      budget: 1500000.5,
      fund_source: null,
      start_date: '2026-01-01',
      target_end_date: null,
      barangay_id: null,
    })
  })

  it('rejects missing or invalid fields with a clear message', () => {
    expect(validateProject({ ...valid, name: 'Ro' })).toMatch(/3 to 150/)
    expect(validateProject({ ...valid, officeId: null })).toBe('Choose the implementing office.')
    expect(validateProject({ ...valid, lat: null })).toBe('Set the project location on the map.')
    expect(validateProject({ ...valid, lat: 14.6, lng: 121.0 })).toMatch(/inside the Municipality of Cuenca/)
    expect(validateProject({ ...valid, budget: '-5' })).toMatch(/budget in pesos/)
    expect(validateProject({ ...valid, contractor: 'X' })).toMatch(/2 to 150/)
    expect(validateProject({ ...valid, startDate: '2026-05-01', targetEndDate: '2026-04-01' })).toMatch(/target completion/)
  })

  it('checks progress updates', () => {
    const update = { updateDate: '2026-12-01', note: 'Base course laid.', percent: '40', photoPath: null }
    expect(validateUpdate(update)).toBeNull()
    expect(validateUpdate({ ...update, percent: '101' })).toMatch(/0 to 100/)
    expect(validateUpdate({ ...update, percent: '4.5' })).toMatch(/0 to 100/)
    expect(validateUpdate({ ...update, note: 'ok' })).toMatch(/3 to 1,000/)
    expect(validateUpdate({ ...update, updateDate: '' })).toMatch(/date/)
  })

  it('uses Philippine time for today', () => {
    expect(todayInManila(new Date('2026-12-05T17:30:00Z'))).toBe('2026-12-06')
    expect(todayInManila(new Date('2026-12-05T10:00:00Z'))).toBe('2026-12-05')
  })
})
