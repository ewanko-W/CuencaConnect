import {
  COMMUNITY_ISSUE_CATEGORIES,
  EMERGENCY_CATEGORIES,
  type ReportCategory,
  type ReportDraft,
  type ReportType,
} from './types'

const EMERGENCY: readonly string[] = EMERGENCY_CATEGORIES
const COMMUNITY: readonly string[] = COMMUNITY_ISSUE_CATEGORIES

/** The categories of one report type, in display order. */
export function categoriesOfType(type: ReportType): readonly ReportCategory[] {
  return type === 'emergency' ? EMERGENCY_CATEGORIES : COMMUNITY_ISSUE_CATEGORIES
}

export function typeOfCategory(category: ReportCategory): ReportType {
  return EMERGENCY.includes(category) ? 'emergency' : 'community_issue'
}

/**
 * The type and categories to send for an outbox draft. Drafts saved before
 * the split may lack the type, use the old "other" category, or mix both
 * types; they follow the database migration ("Emergency wins"): the report
 * is an Emergency when any category is an emergency one, "other" becomes
 * Other Emergency or Other Community Issue, and categories of the other
 * type are dropped.
 */
export function draftTypeAndCategories(draft: Pick<ReportDraft, 'reportType' | 'categories'>): {
  reportType: ReportType
  categories: ReportCategory[]
} {
  const codes = draft.categories as readonly string[]
  const reportType: ReportType =
    draft.reportType ?? (codes.some((c) => EMERGENCY.includes(c)) ? 'emergency' : 'community_issue')
  const allowed = reportType === 'emergency' ? EMERGENCY : COMMUNITY
  const mapped = codes.map((c) => (c === 'other' ? (reportType === 'emergency' ? 'other_emergency' : 'other_issue') : c))
  const categories = [...new Set(mapped)].filter((c) => allowed.includes(c)) as ReportCategory[]
  return { reportType, categories }
}
