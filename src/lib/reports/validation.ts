import i18n from '../../i18n'
import { isWithinCuenca, type LatLng } from '../geo/cuenca'
import { MAX_CATEGORIES, type ReportCategory } from './types'

export const DESCRIPTION_MIN = 10
export const DESCRIPTION_MAX = 1000
export const MAX_PHOTOS = 3

export interface ReportFormInput {
  categories: ReportCategory[]
  description: string
  location: LatLng | null
  photoCount: number
}

export type ReportFormErrors = Partial<Record<'categories' | 'description' | 'location' | 'photos', string>>

/** UX validation; submit_report and table constraints enforce the same rules. */
export function validateReportForm(input: ReportFormInput): ReportFormErrors {
  const errors: ReportFormErrors = {}
  if (input.categories.length === 0) {
    errors.categories = i18n.t('resident.report.errors.category')
  } else if (input.categories.length > MAX_CATEGORIES) {
    errors.categories = i18n.t('resident.report.errors.tooManyCategories', { max: MAX_CATEGORIES })
  } else if (new Set(input.categories).size !== input.categories.length) {
    errors.categories = i18n.t('resident.report.errors.duplicateCategory')
  }

  const length = input.description.trim().length
  if (length < DESCRIPTION_MIN) {
    errors.description = i18n.t('resident.report.errors.descriptionShort', { min: DESCRIPTION_MIN })
  } else if (length > DESCRIPTION_MAX) {
    errors.description = i18n.t('resident.report.errors.descriptionLong', { max: DESCRIPTION_MAX })
  }

  if (!input.location) {
    errors.location = i18n.t('resident.report.errors.location')
  } else if (!isWithinCuenca(input.location)) {
    errors.location = i18n.t('resident.report.errors.outsideCuenca')
  }

  if (input.photoCount > MAX_PHOTOS) errors.photos = i18n.t('resident.report.errors.photos', { max: MAX_PHOTOS })
  return errors
}
