import type { ReportCategory } from '../../lib/reports/types'

/** Category names joined for an aria-label or a pin title, main category first. */
export function categoryNames(categories: ReportCategory[], t: (key: `categories.${ReportCategory}`) => string): string {
  return categories.map((c) => t(`categories.${c}`)).join(', ')
}
