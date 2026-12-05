/**
 * Client-side validation for the registration form. This only improves the
 * user experience; the database enforces the same rules (consent version,
 * barangay, display name length) in handle_new_user and table constraints.
 */
export interface RegistrationInput {
  displayName: string
  barangayId: string
  email: string
  password: string
  confirmPassword: string
  consent: boolean
}

import i18n from '../../i18n'

export type RegistrationErrors = Partial<Record<keyof RegistrationInput, string>>

export const PASSWORD_MIN_LENGTH = 8

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateRegistration(input: RegistrationInput): RegistrationErrors {
  const errors: RegistrationErrors = {}
  const name = input.displayName.trim()

  if (name.length < 2 || name.length > 60) {
    errors.displayName = i18n.t('auth.errors.displayName')
  }
  if (!/^\d+$/.test(input.barangayId)) {
    errors.barangayId = i18n.t('auth.errors.barangay')
  }
  if (!EMAIL_PATTERN.test(input.email.trim())) {
    errors.email = i18n.t('auth.errors.email')
  }
  // Matches Supabase Auth: minimum_password_length 8, password_requirements letters_digits.
  if (input.password.length < PASSWORD_MIN_LENGTH || !/[A-Za-z]/.test(input.password) || !/\d/.test(input.password)) {
    errors.password = i18n.t('auth.errors.password', { min: PASSWORD_MIN_LENGTH })
  }
  if (input.confirmPassword !== input.password) {
    errors.confirmPassword = i18n.t('auth.errors.confirmPassword')
  }
  if (!input.consent) {
    errors.consent = i18n.t('auth.errors.consent')
  }
  return errors
}

export function hasErrors(errors: RegistrationErrors): boolean {
  return Object.keys(errors).length > 0
}
