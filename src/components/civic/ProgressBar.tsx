import { useTranslation } from 'react-i18next'
import { clampPercent } from '../../lib/civic/projects'

/** Project progress: an accessible progress bar with a visible "45% complete" label. */
export function ProgressBar({ percent, label }: { percent: number; label?: string }) {
  const { t } = useTranslation()
  const value = clampPercent(percent)
  const text = t('resident.projects.progress', { percent: value })
  return (
    <div className="progress">
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label ?? t('resident.projects.progressLabel')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={text}
      >
        <span className="progress__bar" style={{ width: `${value}%` }} />
      </div>
      <span className="progress__text small">{text}</span>
    </div>
  )
}
