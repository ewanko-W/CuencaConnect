import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { VoteCounts } from '../../components/reports/VoteCounts'
import { Marker } from 'react-leaflet'
import { Link, useParams } from 'react-router-dom'
import { SeverityBadge } from '../../components/admin/SeverityBadge'
import { BaseMap } from '../../components/map/BaseMap'
import { pinIcon } from '../../components/map/pinIcon'
import { CommunityBadge } from '../../components/reports/CommunityBadge'
import { ReportTypeBadge } from '../../components/reports/ReportTypeBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { StatusTimeline } from '../../components/reports/StatusTimeline'
import { fetchActiveOffices, fetchAdminReport } from '../../lib/admin/api'
import { formatDateTime } from '../../lib/format'
import { RouteHistory } from '../../components/reports/RouteHistory'
import { PossibleDuplicates } from './PossibleDuplicates'
import { ReclassifyCard } from './ReclassifyCard'
import { ReviewCard, RoutingCard } from './RoutingCards'
import { useAsyncData } from '../../lib/useAsyncData'

const SOURCE_KEYS = {
  gps: 'admin.report.sourceGps',
  adjusted: 'admin.report.sourceAdjusted',
  manual: 'admin.report.sourceManual',
} as const

export function AdminReportPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const report = useAsyncData(() => fetchAdminReport(id), [id])
  const offices = useAsyncData(fetchActiveOffices, [])
  const r = report.data

  return (
    <section className="stack">
      <Link to="/admin/command" className="back-link">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('admin.report.back')}
      </Link>

      {report.loading && !r && <p role="status">{t('admin.report.loading')}</p>}
      {report.error && (
        <div className="alert alert--error" role="alert">
          {report.error}
        </div>
      )}

      {r && (
        <>
          <header className="report-header">
            <h1>
              <CategoryList categories={r.categories} size={28} />
            </h1>
            <div className="badge-row">
              <ReportTypeBadge type={r.report_type} />
              <SeverityBadge severity={r.severity} />
              <StatusBadge status={r.status} />
            </div>
          </header>

          <div className="detail-grid">
            <div className="stack">
              <section className="card stack">
                <h2>{t('admin.report.report')}</h2>
                <p className="lead">{r.description}</p>
                <dl className="details">
                  <dt>{t('admin.report.reported')}</dt>
                  <dd>{formatDateTime(r.created_at)}</dd>
                  <dt>{t('admin.report.reporter')}</dt>
                  <dd>{r.reporter?.display_name ?? t('common.unknown')}</dd>
                  <dt>{t('admin.report.barangay')}</dt>
                  <dd>{r.barangay?.name ?? t('common.notSet')}</dd>
                  <dt>{t('admin.report.location')}</dt>
                  <dd>
                    {r.lat.toFixed(5)}, {r.lng.toFixed(5)} (
                    {r.location_source in SOURCE_KEYS
                      ? t(SOURCE_KEYS[r.location_source as keyof typeof SOURCE_KEYS])
                      : r.location_source}
                    {r.gps_accuracy_m ? `, ±${Math.round(r.gps_accuracy_m)} m` : ''})
                  </dd>
                  <dt>{t('admin.report.community')}</dt>
                  <dd>
                    <VoteCounts confirms={r.confirm_count} disputes={r.dispute_count} />{' '}
                    <CommunityBadge status={r.community_status} showPending />
                    {r.is_critical && r.community_status === 'disputed' && (
                      <p className="small text-critical">{t('admin.report.disputedCritical')}</p>
                    )}
                  </dd>
                  <dt>{t('admin.report.keywords')}</dt>
                  <dd>
                    {r.matched_keywords.length > 0 ? (
                      r.matched_keywords.map((k) => (
                        <span key={k} className="chip">
                          {k}
                        </span>
                      ))
                    ) : (
                      <span className="muted">{t('admin.report.noKeywords')}</span>
                    )}
                  </dd>
                  <dt>{t('admin.report.score')}</dt>
                  <dd>{r.priority_score}</dd>
                </dl>
              </section>

              <BaseMap center={{ lat: r.lat, lng: r.lng }} zoom={17} label={t('admin.report.mapLabel')} className="map">
                <Marker position={[r.lat, r.lng]} icon={pinIcon(r.categories[0] ?? 'other_issue', r.severity ?? 'default', r.report_type)} />
              </BaseMap>

              {r.video && (
                <section className="card">
                  <h2>{t('admin.report.video')}</h2>
                  <video
                    className="video-player"
                    src={r.video.url}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={t('admin.report.videoLabel')}
                  />
                  {r.video.durationSeconds !== null && (
                    <p className="muted small">{t('admin.report.duration', { seconds: r.video.durationSeconds })}</p>
                  )}
                </section>
              )}

              {r.photoUrls.length > 0 && (
                <section className="card">
                  <h2>{t('admin.report.photos')}</h2>
                  <div className="photo-grid">
                    {r.photoUrls.map((url, i) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        <img src={url} alt={t('admin.report.photoAlt', { number: i + 1 })} className="photo-thumb photo-thumb--large" />
                      </a>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="stack">
              {/* A critical community issue: Reclassify as Emergency comes first. */}
              {r.report_type === 'community_issue' && r.is_critical && (
                <ReclassifyCard key="reclassify" report={r} onDone={report.reload} />
              )}
              <ReviewCard key={`review-${r.review_status}`} report={r} onDone={report.reload} />
              <PossibleDuplicates reportId={r.id} />
              {/* Remount after each change so the preselected offices follow the new routes. */}
              <RoutingCard
                key={`routing-${r.report_type}-${r.office_ids.join(',')}-${r.status}-${offices.data?.length ?? 0}`}
                report={r}
                offices={offices.data ?? []}
                onDone={report.reload}
              />
              {!(r.report_type === 'community_issue' && r.is_critical) && (
                <ReclassifyCard key="reclassify" report={r} onDone={report.reload} />
              )}
              <section className="card">
                <h2>{t('admin.report.timeline')}</h2>
                <StatusTimeline status={r.status} events={r.events} />
              </section>
              <RouteHistory entries={r.history} />
            </div>
          </div>
        </>
      )}
    </section>
  )
}
