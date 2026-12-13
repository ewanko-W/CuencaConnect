import { CheckCircle2, CopyCheck, Send, ThumbsUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CategoryLabel } from '../../components/icons/CategoryLabel'
import { CommunityBadge } from '../../components/reports/CommunityBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { formatDateTime, formatRelative } from '../../lib/format'
import type { SimilarReport } from '../../lib/reports/types'

/**
 * "A Similar Report May Already Exist": shown in place of the Send button
 * when similar_reports found open reports. Never blocks sending: "Send My
 * Report Anyway" submits the form as usual. "Confirm This Report Instead"
 * appears only where the vote rule allows it (own or followed barangay).
 */
export function SimilarReportsCard({
  items,
  submitting,
  confirmingId,
  error,
  onConfirm,
}: {
  items: SimilarReport[]
  submitting: boolean
  confirmingId: string | null
  error: string | null
  onConfirm: (reportId: string) => void
}) {
  const { t } = useTranslation()
  return (
    <section className="card stack similar-reports" aria-labelledby="similar-reports-title">
      <h2 id="similar-reports-title" className="with-icon">
        <CopyCheck size={22} aria-hidden="true" />
        <span>{t('resident.report.similar.title')}</span>
      </h2>
      <p className="small">{t('resident.report.similar.hint')}</p>
      <ul className="similar-reports__list" aria-label={t('resident.report.similar.listLabel')}>
        {items.map((item) => {
          const labelId = `similar-${item.id}`
          return (
            <li key={item.id} className="similar-reports__item">
              <div id={labelId} className="similar-reports__text">
                <strong>
                  <CategoryLabel category={item.main_category} />
                </strong>
                {item.is_sensitive ? (
                  <p className="muted small">
                    {item.barangay_name
                      ? t('resident.report.similar.inBarangay', { name: item.barangay_name })
                      : t('resident.report.similar.sensitive')}
                  </p>
                ) : (
                  <p className="muted small">
                    {item.distance_m !== null && t('resident.report.similar.distance', { meters: item.distance_m })}
                    {item.created_at && (
                      <>
                        {' · '}
                        <time dateTime={item.created_at} title={formatDateTime(item.created_at)}>
                          {formatRelative(item.created_at)}
                        </time>
                      </>
                    )}
                  </p>
                )}
                {!item.is_sensitive && item.status && (
                  <div className="badge-row">
                    <StatusBadge status={item.status} />
                    {item.community_status && <CommunityBadge status={item.community_status} />}
                  </div>
                )}
              </div>
              {item.my_vote === 'confirm' ? (
                <p className="small with-icon similar-reports__done">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>{t('resident.report.similar.alreadyConfirmed')}</span>
                </p>
              ) : (
                item.can_confirm && (
                  <button
                    type="button"
                    className="button button--small with-icon"
                    aria-describedby={labelId}
                    disabled={submitting || confirmingId !== null}
                    onClick={() => onConfirm(item.id)}
                  >
                    <ThumbsUp size={16} aria-hidden="true" />
                    {confirmingId === item.id ? t('resident.report.similar.confirming') : t('resident.report.similar.confirmInstead')}
                  </button>
                )
              )}
            </li>
          )
        })}
      </ul>
      {error && (
        <p className="field-error small" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button button--primary button--block with-icon" disabled={submitting}>
        <Send size={18} aria-hidden="true" />
        {submitting ? t('resident.report.sending') : t('resident.report.similar.sendAnyway')}
      </button>
    </section>
  )
}
