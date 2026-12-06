import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { categoriesOfType } from '../../lib/reports/reportTypes'
import { MAX_CATEGORIES, REPORT_CATEGORIES, type ReportCategory, type ReportType } from '../../lib/reports/types'
import { CategoryIcon } from '../icons/CategoryLabel'

/**
 * Choose one to three categories. The order of selection is kept: the first
 * one is the main category (used for the map pin). Once the limit is reached,
 * the other options are disabled until one is removed. With a report type,
 * only that type's categories are offered (a report never mixes types).
 */
export function CategoryPicker({
  legend,
  value,
  onChange,
  error,
  max = MAX_CATEGORIES,
  type,
}: {
  legend: string
  value: ReportCategory[]
  onChange: (next: ReportCategory[]) => void
  error?: string
  max?: number
  /** Emergency or Community Issue; all categories when omitted (admin tools). */
  type?: ReportType
}) {
  const { t } = useTranslation()
  const hintId = useId()
  const full = value.length >= max
  const options = type ? categoriesOfType(type) : REPORT_CATEGORIES

  function toggle(category: ReportCategory) {
    onChange(value.includes(category) ? value.filter((c) => c !== category) : [...value, category])
  }

  return (
    <fieldset className="card">
      <legend>{legend}</legend>
      <p id={hintId} className="muted small">
        {t('resident.report.categoriesHint', { max })}
      </p>
      <div className="category-grid">
        {options.map((c) => {
          const position = value.indexOf(c)
          const selected = position >= 0
          const disabled = !selected && full
          return (
            <label
              key={c}
              className={`category-option${selected ? ' category-option--selected' : ''}${disabled ? ' category-option--disabled' : ''}`}
            >
              <input
                type="checkbox"
                className="visually-hidden"
                checked={selected}
                disabled={disabled}
                aria-describedby={hintId}
                onChange={() => toggle(c)}
              />
              <span className="category-option__icon">
                <CategoryIcon category={c} size={22} />
              </span>
              <span className="category-option__text">
                {t(`categories.${c}`)}
              </span>
              {selected && (
                <span className="category-option__order" aria-hidden="true">
                  {position + 1}
                </span>
              )}
            </label>
          )
        })}
      </div>
      {value.length > 1 && (
        <p className="small" aria-live="polite">
          {t('resident.report.mainCategoryIs', { category: t(`categories.${value[0]}`) })}
        </p>
      )}
      {full && (
        <p className="muted small" aria-live="polite">
          {t('resident.report.categoryLimit', { max })}
        </p>
      )}
      {error && <p className="field-error small">{error}</p>}
    </fieldset>
  )
}
