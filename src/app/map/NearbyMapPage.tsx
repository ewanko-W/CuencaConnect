import { ShieldAlert, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Marker } from 'react-leaflet'
import { Link } from 'react-router-dom'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { categoryNames } from '../../components/icons/categoryNames'
import { BaseMap } from '../../components/map/BaseMap'
import { pinIcon } from '../../components/map/pinIcon'
import { CommunityBadge, DisputedCriticalNote } from '../../components/reports/CommunityBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { VoteButtons } from '../../components/reports/VoteButtons'
import { VerificationGate } from '../../components/VerificationGate'
import { formatReportedDay } from '../../lib/format'
import { CUENCA_CENTER } from '../../lib/geo/cuenca'
import { fetchNearbyReports } from '../../lib/reports/api'
import type { MapReport, NearbyReport, SensitiveCount, VoteResult } from '../../lib/reports/types'
import { useAsyncData } from '../../lib/useAsyncData'

/**
 * "Reports in my barangays": open reports in the resident's own and followed
 * barangays, from nearby_reports(). The device location is never used.
 */
export function NearbyMapPage() {
  const { t } = useTranslation()
  return (
    <section className="stack">
      <h1>{t('resident.map.title')}</h1>
      <VerificationGate feature="map">
        <BarangayReports />
      </VerificationGate>
    </section>
  )
}

function isReport(row: NearbyReport): row is MapReport {
  return row.kind === 'report'
}

function BarangayReports() {
  const { t } = useTranslation()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<Record<string, VoteResult>>({})
  const { data, error, loading, reload } = useAsyncData(fetchNearbyReports, [])

  const reports = useMemo(
    () => (data ?? []).filter(isReport).map((r) => ({ ...r, ...(overrides[r.id] ?? {}) })),
    [data, overrides],
  )
  const counts = useMemo(() => (data ?? []).filter((r): r is SensitiveCount => r.kind === 'sensitive_count'), [data])
  const selected = reports.find((r) => r.id === selectedId) ?? null

  function recordVote(id: string, result: VoteResult) {
    setOverrides((o) => ({ ...o, [id]: result }))
  }

  return (
    <div className="stack">
      <p className="muted small">{t('resident.map.intro')}</p>
      <p className="small">
        <Trans i18nKey="resident.map.followHint" components={{ profileLink: <Link to="/app/profile" /> }} />
      </p>

      <BaseMap center={CUENCA_CENTER} zoom={14} label={t('resident.map.label')} className="map map--nearby">
        {reports
          .filter((r) => r.lat !== null && r.lng !== null)
          .map((r) => (
            <Marker
              key={r.id}
              position={[r.lat!, r.lng!]}
              icon={pinIcon(r.categories[0] ?? 'other_issue', r.is_mine ? 'mine' : r.is_critical ? 'critical' : 'default')}
              title={t('resident.map.pinTitle', { category: categoryNames(r.categories, t), barangay: r.barangay_name })}
              eventHandlers={{ click: () => setSelectedId(r.id) }}
            />
          ))}
        {counts
          .filter((c) => c.lat !== null && c.lng !== null)
          .map((c) => (
            <Marker
              key={`count-${c.barangay_id}`}
              position={[c.lat!, c.lng!]}
              icon={pinIcon('location')}
              title={t('resident.map.sensitiveCount', { count: c.sensitive_count, barangay: c.barangay_name })}
            />
          ))}
      </BaseMap>

      {selected && (
        <IncidentCard key={selected.id} report={selected} onVote={recordVote} onClose={() => setSelectedId(null)} />
      )}

      {loading && !data && <p role="status">{t('resident.map.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}

      {data && (
        <section aria-labelledby="incident-list-title" className="stack">
          <h2 id="incident-list-title">
            {reports.length === 0 && counts.length === 0
              ? t('resident.map.none')
              : t('resident.map.count', { count: reports.length + counts.reduce((n, c) => n + c.sensitive_count, 0) })}
          </h2>
          {counts.length > 0 && (
            <ul className="list" aria-label={t('resident.map.sensitiveListLabel')}>
              {counts.map((c) => (
                <li key={c.barangay_id} className="card with-icon sensitive-count">
                  <ShieldAlert size={20} aria-hidden="true" />
                  <span>{t('resident.map.sensitiveCount', { count: c.sensitive_count, barangay: c.barangay_name })}</span>
                </li>
              ))}
            </ul>
          )}
          <ul className="list">
            {reports.map((r) => (
              <li key={r.id}>
                <button type="button" className="list__item list__item--button card" onClick={() => setSelectedId(r.id)}>
                  <span>
                    <strong>
                      <CategoryList categories={r.categories} />
                    </strong>
                    <span className="muted small">
                      {' '}
                      · {r.barangay_name} · {formatReportedDay(r.reported_date, r.reported_hour)}
                      {r.is_mine && ` · ${t('resident.map.yourReport')}`}
                    </span>
                  </span>
                  <span className="badge-row">
                    {r.is_critical && <span className="badge badge--sev-critical">{t('priority.critical')}</span>}
                    <CommunityBadge status={r.community_status} />
                    <StatusBadge status={r.status} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function IncidentCard({
  report,
  onVote,
  onClose,
}: {
  report: MapReport
  onVote: (id: string, result: VoteResult) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <article
      className="card stack incident-card"
      aria-label={t('resident.map.incident', { category: categoryNames(report.categories, t) })}
    >
      <header className="report-header">
        <h2>
          <CategoryList categories={report.categories} size={22} />
        </h2>
        <button type="button" className="button button--small" onClick={onClose} aria-label={t('resident.map.closeDetails')}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <p className="badge-row">
        {report.is_critical && <span className="badge badge--sev-critical">{t('priority.critical')}</span>}
        <StatusBadge status={report.status} />
        <CommunityBadge status={report.community_status} />
      </p>
      <p className="muted small">
        {report.barangay_name} · {formatReportedDay(report.reported_date, report.reported_hour)}
      </p>
      {report.is_sensitive && <p className="muted small">{t('resident.map.sensitiveLocation')}</p>}
      {report.is_critical && report.community_status === 'disputed' && <DisputedCriticalNote />}
      <p className="small">{t('resident.map.haveYouSeen')}</p>
      <VoteButtons
        reportId={report.id}
        initial={{ confirm_count: report.confirm_count, dispute_count: report.dispute_count, my_vote: report.my_vote }}
        disabledReason={report.is_mine ? t('votes.ownReport') : undefined}
        onChange={(result) => onVote(report.id, result)}
      />
    </article>
  )
}
