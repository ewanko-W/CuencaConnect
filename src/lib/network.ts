import i18n from '../i18n'

/** True when the browser reports no network connection. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Errors worth retrying later (no connection), as opposed to rule violations. */
export function isRetryableError(error: unknown): boolean {
  if (isOffline()) return true
  const message = error instanceof Error ? error.message : String(error)
  return /failed to fetch|networkerror|network error|network request failed|load failed|fetch failed|timeout|offline/i.test(message)
}

/** Shown instead of a network error while the device is offline. */
export function offlineLoadMessage(): string {
  return i18n.t('common.offlineLoad')
}
