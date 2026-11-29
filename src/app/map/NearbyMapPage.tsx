import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { categoryNames } from '../../components/icons/categoryNames'
import { useMemo, useState } from 'react'
import { Marker } from 'react-leaflet'
import { BaseMap } from '../../components/map/BaseMap'
import { pinIcon } from '../../components/map/pinIcon'
import { CommunityBadge, DisputedCriticalNote } from '../../components/reports/CommunityBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { VoteButtons } from '../../components/reports/VoteButtons'
import { VerificationGate } from '../../components/VerificationGate'
import { formatRelative } from '../../lib/format'
import { CUENCA_CENTER, formatDistance, isWithinCuenca, type LatLng } from '../../lib/geo/cuenca'
import { isUsableFix, useGeolocation } from '../../lib/geo/useGeolocation'
import { fetchNearbyReports } from '../../lib/reports/api'
import type { NearbyReport, VoteResult } from '../../lib/reports/types'
import { useAsyncData } from '../../lib/useAsyncData'

const RADIUS_M = 3000

export function NearbyMapPage() {
  const { t } = useTranslation()
  return (
    <section className="stack">
      <h1>{t('resident.map.title')}</h1>
      <VerificationGate feature="map">
        <NearbyMap />
      </VerificationGate>
    </section>
  )
}

function NearbyMap() {
  const { t } = useTranslation()
  const { state: geo, fix } = useGeolocation({ auto: true })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<Record<string, VoteResult>>({})

  // Outside Cuenca (e.g., testing elsewhere): use the town center instead.
  const center: LatLng = isUsableFix(fix) && isWithinCuenca(fix) ? { lat: fix.lat, lng: fix.lng } : CUENCA_CENTER

  const { data, error, loading, reload } = useAsyncData(
    () => fetchNearbyReports(center.lat, center.lng, RADIUS_M),
    [center.lat, center.lng],
  )

  const reports = useMemo(
    () => (data ?? []).map((r) => ({ ...r, ...(overrides[r.id] ?? {}) })),
    [data, overrides],
  )
  const selected = reports.find((r) => r.id === selectedId) ?? null

  function recordVote(id: string, result: VoteResult) {
    setOverrides((o) => ({ ...o, [id]: result }))
  }

  return (
    <div className="stack">
      <p className="muted small" aria-live="polite">
        {geo.status === 'locating'
          ? t('resident.map.locating')
          : t('resident.map.intro', { distance: formatDistance(RADIUS_M) })}
      </p>

      <BaseMap center={center} zoom={15} label={t('resident.map.label')} className="map map--nearby">
        {reports.map((r) => (
          <Marker
            key={r.id}
            position={[r.approx_lat, r.approx_lng]}
            icon={pinIcon(r.categories[0] ?? 'other', r.is_mine ? 'mine' : 'default')}
            title={t('resident.map.pinTitle', {
              category: categoryNames(r.categories, t),
              distance: formatDistance(r.distance_m),
            })}
            eventHandlers={{ click: () => setSelectedId(r.id) }}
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
        <section aria-labelledby="incident-list-title">
          <h2 id="incident-list-title">
            {reports.length === 0 ? t('resident.map.none') : t('resident.map.count', { count: reports.length })}
          </h2>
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
                      · {formatDistance(r.distance_m)} · {formatRelative(r.created_at)}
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
  report: NearbyReport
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
        {t('resident.map.away', { distance: formatDistance(report.distance_m) })} ·{' '}
        {t('resident.map.reportedAgo', { time: formatRelative(report.created_at) })}
      </p>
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
