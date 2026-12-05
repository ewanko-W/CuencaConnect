import { WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useOnlineStatus } from './useOnlineStatus'

export type OfflineContext = 'resident' | 'staff' | 'auth'

/** Clear, persistent notice shown while the device has no connection. */
export function OfflineBanner({ context }: { context: OfflineContext }) {
  const { t } = useTranslation()
  const online = useOnlineStatus()
  if (online) return null
  return (
    <div className="offline-banner" role="status" aria-live="polite">
      <WifiOff size={20} aria-hidden="true" className="offline-banner__icon" />
      <p>
        <strong>{t('offline.title')}</strong> {t(`offline.${context}`)}
      </p>
    </div>
  )
}
