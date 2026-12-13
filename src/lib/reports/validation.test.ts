import { describe, expect, it } from 'vitest'
import { CUENCA_CENTER, isWithinCuenca } from '../geo/cuenca'
import { validateReportForm, type ReportFormInput } from './validation'

const valid: ReportFormInput = {
  categories: ['flood'],
  description: 'Flooded street near the plaza.',
  location: CUENCA_CENTER,
  photoCount: 1,
}

describe('validateReportForm', () => {
  it('accepts a complete report', () => {
    expect(validateReportForm(valid)).toEqual({})
  })

  it('requires a category, a description of 10+ characters, and a location', () => {
    expect(Object.keys(validateReportForm({ categories: [], description: 'short', location: null, photoCount: 0 })).sort()).toEqual(
      ['categories', 'description', 'location'],
    )
  })

  it('accepts up to three distinct categories', () => {
    expect(validateReportForm({ ...valid, categories: ['flood', 'road', 'medical'] })).toEqual({})
    expect(validateReportForm({ ...valid, categories: ['flood', 'road', 'medical', 'fire'] }).categories).toMatch(/at most 3/)
    expect(validateReportForm({ ...valid, categories: ['flood', 'flood'] }).categories).toMatch(/once/)
  })

  it('rejects a pin outside Cuenca', () => {
    expect(validateReportForm({ ...valid, location: { lat: 14.5995, lng: 120.9842 } }).location).toMatch(/outside Cuenca/)
  })

  it('allows at most three photos', () => {
    expect(validateReportForm({ ...valid, photoCount: 4 }).photos).toBeDefined()
  })
})

describe('isWithinCuenca', () => {
  it('matches the database bounding box', () => {
    expect(isWithinCuenca(CUENCA_CENTER)).toBe(true)
    expect(isWithinCuenca({ lat: 13.84, lng: 120.98 })).toBe(true)
    expect(isWithinCuenca({ lat: 13.83, lng: 121.05 })).toBe(false)
    expect(isWithinCuenca({ lat: 13.91, lng: 121.13 })).toBe(false)
  })
})
