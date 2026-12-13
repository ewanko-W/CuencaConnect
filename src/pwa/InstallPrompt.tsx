import { Download } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { useInstallPrompt } from './useInstallPrompt'

export function InstallPrompt() {
  const { t } = useTranslation()
  const { canPrompt, showIosHint, promptInstall } = useInstallPrompt()

  if (canPrompt) {
    return (
      <div className="card install-card">
        <p>{t('install.prompt')}</p>
        <button type="button" className="button button--primary with-icon" onClick={() => void promptInstall()}>
          <Download size={18} aria-hidden="true" />
          {t('install.button')}
        </button>
      </div>
    )
  }

  if (showIosHint) {
    return (
      <div className="card install-card">
        <p>
          <Trans i18nKey="install.ios" components={{ strong: <strong /> }} />
        </p>
      </div>
    )
  }

  return null
}
