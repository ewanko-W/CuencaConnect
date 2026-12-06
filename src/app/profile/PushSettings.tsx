import { Bell, BellOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { currentSubscription, disablePush, enablePush, pushSupport } from '../../pwa/push'
import { ReportUpdatesSetting } from './ReportUpdatesSetting'

type State = 'loading' | 'on' | 'off'

/**
 * Notifications: turns Web Push on or off for this browser (alerts and
 * report updates share the subscription), explaining why when push is not
 * possible (iPhone not installed, unsupported browser, blocked permission,
 * or not set up on this server), and the "Report Updates" switch.
 */
export function PushSettings() {
  const { t } = useTranslation()
  const support = pushSupport()
  const [state, setState] = useState<State>(support === 'supported' ? 'loading' : 'off')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'warning'; text: string } | null>(null)

  useEffect(() => {
    if (support !== 'supported') return
    let active = true
    currentSubscription()
      .then((sub) => {
        if (active) setState(sub ? 'on' : 'off')
      })
      .catch(() => {
        if (active) setState('off')
      })
    return () => {
      active = false
    }
  }, [support])

  async function toggle() {
    setBusy(true)
    setMessage(null)
    try {
      if (state === 'on') {
        await disablePush()
        setState('off')
      } else if ((await enablePush()) === 'enabled') {
        setState('on')
      } else {
        setMessage({ kind: 'warning', text: t('resident.profile.push.denied') })
      }
    } catch {
      setMessage({ kind: 'error', text: t('resident.profile.push.failed') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="push-title">
      <h2 id="push-title">{t('resident.profile.push.title')}</h2>
      <p className="muted small">{t('resident.profile.push.hint')}</p>
      {support === 'supported' && (
        <>
          <p className="small" role="status">
            {state === 'loading' ? t('common.loading') : state === 'on' ? t('resident.profile.push.on') : t('resident.profile.push.off')}
          </p>
          <button
            type="button"
            className={`button with-icon${state === 'on' ? '' : ' button--primary'}`}
            disabled={busy || state === 'loading'}
            aria-pressed={state === 'on'}
            onClick={() => void toggle()}
          >
            {state === 'on' ? <BellOff size={18} aria-hidden="true" /> : <Bell size={18} aria-hidden="true" />}
            {state === 'on' ? t('resident.profile.push.turnOff') : t('resident.profile.push.turnOn')}
          </button>
        </>
      )}
      {support === 'ios-needs-install' && <p className="alert alert--warning small">{t('resident.profile.push.ios')}</p>}
      {support === 'unsupported' && <p className="muted small">{t('resident.profile.push.unsupported')}</p>}
      {support === 'not-configured' && <p className="muted small">{t('resident.profile.push.notConfigured')}</p>}
      {message && (
        <p className={`alert alert--${message.kind} small`} role="alert">
          {message.text}
        </p>
      )}
      <ReportUpdatesSetting />
    </section>
  )
}
