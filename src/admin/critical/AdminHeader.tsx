import { Bell, BellOff, Volume2, VolumeX } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePushToggle } from '../../pwa/usePushToggle'
import { useCriticalAlerts } from './CriticalAlertsContext'

/**
 * Admin header controls: Web Push for this computer (critical reports and
 * alerts share the browser's subscription, saved with
 * save_push_subscription) and the critical report tone.
 */
export function AdminHeader() {
  const { t } = useTranslation()
  const push = usePushToggle()
  const { sound } = useCriticalAlerts()

  return (
    <div className="admin-header" role="group" aria-label={t('admin.critical.controls')}>
      {push.support === 'supported' && (
        <button
          type="button"
          className="button button--small with-icon"
          disabled={push.busy || push.state === 'loading'}
          onClick={() => void push.toggle()}
        >
          {push.state === 'on' ? <BellOff size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
          {push.state === 'on' ? t('admin.critical.push.turnOff') : t('admin.critical.push.turnOn')}
        </button>
      )}
      {(push.support === 'unsupported' || push.support === 'ios-needs-install') && (
        <span className="muted small">{t('admin.critical.push.unsupported')}</span>
      )}
      {sound.supported && sound.on && !sound.unlocked && (
        <button type="button" className="button button--small button--primary with-icon" onClick={sound.enable}>
          <Volume2 size={16} aria-hidden="true" />
          {t('admin.critical.sound.enable')}
        </button>
      )}
      {sound.supported && (
        <button
          type="button"
          className="button button--small with-icon"
          aria-pressed={!sound.on}
          onClick={sound.toggleMute}
        >
          {sound.on ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
          {t('admin.critical.sound.mute')}
        </button>
      )}
      {push.problem && (
        <p className={`alert alert--${push.problem === 'denied' ? 'warning' : 'error'} small admin-header__message`} role="alert">
          {t(`admin.critical.push.${push.problem}`)}
        </p>
      )}
    </div>
  )
}
