import { Timer } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useTimingEnabled } from '../../lib/timing/logger'
import { DEVICE_LABEL_MAX, readTestSettings, saveTestSettings, type TestNetwork } from '../../lib/timing/settings'

/**
 * Test Settings, shown only while the test timing log is on: the tester
 * names this device ("Phone A") and chooses the network for the trials.
 * Both are remembered in this browser.
 */
export function TimingSettingsPanel() {
  const { t } = useTranslation()
  const enabled = useTimingEnabled()
  const [settings, setSettings] = useState(readTestSettings)
  const id = useId()
  if (!enabled) return null

  function change(next: { deviceLabel?: string; network?: TestNetwork }) {
    saveTestSettings(next)
    setSettings(readTestSettings())
  }

  return (
    <section className="card stack timing-panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="with-icon">
        <Timer size={20} aria-hidden="true" />
        <span>{t('timing.panel.title')}</span>
      </h2>
      <p className="small">{t('timing.panel.intro')}</p>
      <div className="field">
        <label htmlFor={`${id}-device`}>{t('timing.panel.deviceLabel')}</label>
        <input
          id={`${id}-device`}
          type="text"
          value={settings.deviceLabel}
          maxLength={DEVICE_LABEL_MAX}
          autoComplete="off"
          aria-describedby={`${id}-hint`}
          onChange={(e) => change({ deviceLabel: e.target.value })}
        />
        <small id={`${id}-hint`} className="muted">
          {t('timing.panel.deviceHint')}
        </small>
      </div>
      <fieldset className="segmented">
        <legend>{t('timing.panel.network')}</legend>
        {(['wifi', 'cellular'] as const).map((network) => (
          <label key={network} className="segmented__option">
            <input
              type="radio"
              name={`${id}-network`}
              checked={settings.network === network}
              onChange={() => change({ network })}
            />
            {t(`timing.network.${network}`)}
          </label>
        ))}
      </fieldset>
      {settings.network === 'unknown' && <p className="small muted">{t('timing.panel.chooseNetwork')}</p>}
    </section>
  )
}
