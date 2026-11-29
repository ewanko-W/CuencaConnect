import { useTranslation } from 'react-i18next'
import type { ReportCategory } from '../../lib/reports/types'
import { CATEGORY_ICONS } from './categoryIcons'

/** Decorative category icon; the label next to it carries the meaning. */
export function CategoryIcon({ category, size = 18 }: { category: ReportCategory; size?: number }) {
  const Icon = CATEGORY_ICONS[category]
  return <Icon size={size} aria-hidden="true" focusable="false" className="icon" />
}

/** Icon plus the category name in the user's language. */
export function CategoryLabel({ category, size }: { category: ReportCategory; size?: number }) {
  const { t } = useTranslation()
  return (
    <span className="with-icon">
      <CategoryIcon category={category} size={size} />
      <span>{t(`categories.${category}`)}</span>
    </span>
  )
}
