import { ArrowLeft } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { VoteCounts } from '../../components/reports/VoteCounts'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ReporterPrivacyNote } from '../../components/reports/ReporterPrivacyNote'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { ReportTypeBadge } from '../../components/reports/ReportTypeBadge'
import { UrgentReportAdvice } from '../../components/reports/UrgentReportAdvice'
import { RouteStatusBadge } from '../../components/reports/RouteStatusBadge'
import { StatusTimeline } from '../../components/reports/StatusTimeline'
import { formatDateTime } from '../../lib/format'
import { fetchReportDetail } from '../../lib/reports/api'
import { useReportUpdates } from '../../lib/reports/ReportUpdatesContext'
import { useAsyncData } from '../../lib/useAsyncData'
import type { ReportStatus } from '../../lib/reports/types'

function isActiveStatus(status: ReportStatus): boolean {
  return status !== 'resolved' && status !== 'rejected' && status !== 'duplicate'
}

export function ReportDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const location = useLocation()
  const justSubmitted = (location.state as { justSubmitted?: boolean } | null)?.justSubmitted
  const { version, unreadReportIds, markRead } = useReportUpdates()
  // Reload when a report update arrives (Realtime), so the status changes live.
  const { data: report, error, loading, reload } = useAsyncData(() => fetchReportDetail(id), [id, version])
  // Opening the report (or seeing a new update while it is open) marks its updates as read.
  const hasUnread = unreadReportIds.includes(id)
  useEffect(() => {
    if (hasUnread) markRead(id)
  }, [hasUnread, id, markRead])

  return (
    <section className="stack">
      <Link to="/app/reports" className="back-link">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('resident.detail.back')}
      </Link>

      {justSubmitted && (
        <p className="alert alert--success" role="status">
          {t('resident.detail.justSubmitted')}
        </p>
      )}

      {loading && !report && <p role="status">{t('resident.detail.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}

      {report && (
        <>
          <header className="report-header">
            <h1>
              <CategoryList categories={report.categories} size={28} />
            </h1>
            <span className="report-badges">
              <ReportTypeBadge type={report.report_type} />
              <StatusBadge status={report.status} />
            </span>
          </header>
          {/* A Community Issue that triage marked critical (for example, a live wire). */}
          {report.report_type === 'community_issue' && report.is_critical && isActiveStatus(report.status) && (
            <UrgentReportAdvice />
          )}
          <p className="muted small">{t('resident.detail.reported', { date: formatDateTime(report.created_at) })}</p>

          <section className="card">
            <h2>{t('resident.detail.status')}</h2>
            {report.review_reason && (
              <p className="alert alert--warning small">{t('resident.detail.reason', { reason: report.review_reason })}</p>
            )}
            <StatusTimeline status={report.status} events={report.events} />
            <ReporterPrivacyNote />
          </section>

          {report.offices.length > 0 && (
            <section className="card stack" aria-labelledby="offices-title">
              <h2 id="offices-title">{t('resident.detail.offices')}</h2>
              <ul className="list">
                {report.offices.map((office) => (
                  <li key={office.name} className="office-progress">
                    <span>{office.name}</span>
                    <RouteStatusBadge status={office.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card stack">
            <h2>{t('resident.detail.details')}</h2>
            <p>{report.description}</p>
            <p className="muted small">
              {t('resident.detail.location', {
                lat: report.lat.toFixed(5),
                lng: report.lng.toFixed(5),
                source:
                  report.location_source === 'gps' ? t('resident.detail.sourceGps') : t('resident.detail.sourceAdjusted'),
              })}
            </p>
            <p className="muted small">
              {t('resident.detail.nearbyResidents')} <VoteCounts confirms={report.confirm_count} disputes={report.dispute_count} />
            </p>
          </section>

          {report.videoUrl && (
            <section className="card">
              <h2>{t('resident.detail.video')}</h2>
              <video
                className="video-player"
                src={report.videoUrl}
                controls
                playsInline
                preload="metadata"
                aria-label={t('resident.detail.videoLabel')}
              />
            </section>
          )}

          {report.photoUrls.length > 0 && (
            <section className="card">
              <h2>{t('resident.detail.photos')}</h2>
              <div className="photo-grid">
                {report.photoUrls.map((url, i) => (
                  <img key={url} src={url} alt={t('resident.detail.photoAlt', { number: i + 1 })} className="photo-thumb" />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </section>
  )
}
