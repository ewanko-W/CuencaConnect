import { describe, expect, it } from 'vitest'
import { categoriesOfType, draftTypeAndCategories, typeOfCategory } from './reportTypes'
import { COMMUNITY_ISSUE_CATEGORIES, EMERGENCY_CATEGORIES, REPORT_CATEGORIES, type ReportCategory } from './types'

describe('report types', () => {
  it('gives every category exactly one type', () => {
    expect([...categoriesOfType('emergency'), ...categoriesOfType('community_issue')].sort()).toEqual(
      [...REPORT_CATEGORIES].sort(),
    )
    for (const c of EMERGENCY_CATEGORIES) expect(typeOfCategory(c)).toBe('emergency')
    for (const c of COMMUNITY_ISSUE_CATEGORIES) expect(typeOfCategory(c)).toBe('community_issue')
  })

  it('keeps the type and categories of a new draft', () => {
    expect(draftTypeAndCategories({ reportType: 'community_issue', categories: ['road', 'waste'] })).toEqual({
      reportType: 'community_issue',
      categories: ['road', 'waste'],
    })
  })

  // Drafts saved on the device before the split follow the database migration.
  it.each([
    [['flood', 'road'], 'emergency', ['flood']], // mixed: Emergency wins, the community category is dropped
    [['road', 'fire'], 'emergency', ['fire']],
    [['road', 'other'], 'community_issue', ['road', 'other_issue']],
    [['other'], 'community_issue', ['other_issue']],
    [['other', 'medical'], 'emergency', ['other_emergency', 'medical']],
    [['waste'], 'community_issue', ['waste']],
  ])('migrates the old draft %j to %s %j', (categories, reportType, expected) => {
    expect(draftTypeAndCategories({ categories: categories as ReportCategory[] })).toEqual({
      reportType,
      categories: expected,
    })
  })
})
