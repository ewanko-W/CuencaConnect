import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { updateNotifyReportUpdates } from '../../lib/auth/api'
import { useAuth } from '../../lib/auth/AuthContext'

/**
 * "Report Updates" switch (profiles.notify_report_updates, on by default):
 * whether status updates on the resident's reports are also sent as Web
 * Push. They use the same device subscription as alerts; in-app updates
 * always appear.
 */
export function ReportUpdatesSetting() {
  const { t } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  // The value just saved, shown until the profile is reloaded.
  const [saved, setSaved] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const on = saved ?? profile?.notify_report_updates ?? true

  async function change(next: boolean) {
    if (!profile) return
    setBusy(true)
    setFailed(false)
    try {
      await updateNotifyReportUpdates(profile.id, next)
      setSaved(next)
      refreshProfile()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack notification-setting">
      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={on}
          disabled={busy || !profile}
          aria-describedby="report-updates-hint"
          onChange={(e) => void change(e.target.checked)}
        />
        <span>{t('resident.profile.reportUpdates.label')}</span>
      </label>
      <p id="report-updates-hint" className="muted small">
        {t('resident.profile.reportUpdates.hint')}
      </p>
      {failed && (
        <p className="alert alert--error small" role="alert">
          {t('resident.profile.reportUpdates.failed')}
        </p>
      )}
    </div>
  )
}
