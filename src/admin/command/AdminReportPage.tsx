import { ArrowLeft } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { translateServerError } from '../../lib/serverErrors'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { VoteCounts } from '../../components/reports/VoteCounts'
import { useState, type FormEvent } from 'react'
import { Marker } from 'react-leaflet'
import { Link, useParams } from 'react-router-dom'
import { SeverityBadge } from '../../components/admin/SeverityBadge'
import { BaseMap } from '../../components/map/BaseMap'
import { pinIcon } from '../../components/map/pinIcon'
import { CommunityBadge } from '../../components/reports/CommunityBadge'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { StatusTimeline } from '../../components/reports/StatusTimeline'
import { fetchActiveOffices, fetchAdminReport, routeReport, setReportStatus } from '../../lib/admin/api'
import { canRoute, statusActions, type StatusAction } from '../../lib/admin/statusActions'
import type { AdminOffice, AdminReportDetail } from '../../lib/admin/types'
import { formatDateTime } from '../../lib/format'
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
                <Marker position={[r.lat, r.lng]} icon={pinIcon(r.categories[0] ?? 'other', r.severity ?? 'default')} />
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
              <RoutingCard report={r} offices={offices.data ?? []} onDone={report.reload} />
              <StatusCard report={r} onDone={report.reload} />
              <section className="card">
                <h2>{t('admin.report.timeline')}</h2>
                <StatusTimeline status={r.status} events={r.events} />
              </section>
              {r.routing.length > 0 && (
                <section className="card">
                  <h2>{t('admin.report.routingHistory')}</h2>
                  <ol className="routing-list">
                    {r.routing.map((entry) => (
                      <li key={entry.id}>
                        <strong>
                          {entry.from_office ? t('admin.report.fromTo', { from: entry.from_office.name }) : ''}
                          {entry.to_office?.name}
                        </strong>
                        <span className="muted small"> · {formatDateTime(entry.created_at)}</span>
                        {entry.note && <p className="small">{entry.note}</p>}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

export function RoutingCard({
  report,
  offices,
  onDone,
}: {
  report: AdminReportDetail
  offices: AdminOffice[]
  onDone: () => void
}) {
  const { t } = useTranslation()
  const initial = report.assigned_office?.id ?? report.suggested_offices[0]?.id ?? ''
  const [officeId, setOfficeId] = useState<number | ''>(initial)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const routable = canRoute(report.status)
  const unchanged = officeId === report.assigned_office?.id

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (officeId === '') return
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      await routeReport(report.id, officeId, note.trim())
      setNote('')
      setDone(t('admin.routing.sentTo', { office: offices.find((o) => o.id === officeId)?.name ?? t('admin.routing.theOffice') }))
      onDone()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.routing.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="routing-title">
      <h2 id="routing-title">{t('admin.routing.title')}</h2>
      <p className="small">
        {report.assigned_office ? (
          <Trans
            i18nKey="admin.routing.assignedTo"
            values={{ office: report.assigned_office.name }}
            components={{ strong: <strong /> }}
          />
        ) : (
          <strong className="text-critical">{t('admin.routing.notRouted')}</strong>
        )}{' '}
        {report.suggested_offices.length > 0 && (
          <span className="muted">
            {t('admin.routing.suggests', { offices: report.suggested_offices.map((o) => o.name).join(', ') })}
          </span>
        )}
      </p>
      {routable ? (
        <>
          <label className="field">
            <span>{t('admin.routing.office')}</span>
            <select value={officeId === '' ? '' : String(officeId)} onChange={(e) => setOfficeId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">{t('admin.routing.selectOffice')}</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code}){report.suggested_office_ids.includes(o.id) ? t('admin.routing.suggestedTag') : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('admin.routing.note')}</span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="button button--primary" disabled={busy || officeId === '' || unchanged}>
            {busy ? t('admin.routing.routing') : report.assigned_office ? t('admin.routing.reroute') : t('admin.routing.route')}
          </button>
        </>
      ) : (
        <p className="muted small">{t('admin.routing.closed')}</p>
      )}
      {done && (
        <p className="alert alert--success small" role="status">
          {done}
        </p>
      )}
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

export function StatusCard({ report, onDone }: { report: AdminReportDetail; onDone: () => void }) {
  const { t } = useTranslation()
  const actions = statusActions(report.status, report.assigned_office !== null)
  const [pending, setPending] = useState<StatusAction | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function apply(action: StatusAction, withNote: string) {
    setBusy(true)
    setError(null)
    try {
      await setReportStatus(report.id, action.to, withNote.trim())
      setPending(null)
      setNote('')
      onDone()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.statusCard.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="status-title">
      <h2 id="status-title">{t('admin.statusCard.title')}</h2>
      {report.assigned_office === null && report.status === 'submitted' && (
        <p className="muted small">{t('admin.statusCard.routeFirst')}</p>
      )}
      <div className="button-row">
        {actions.map((action) => (
          <button
            key={action.to}
            type="button"
            className={`button button--${action.tone}`}
            disabled={busy}
            aria-pressed={pending?.to === action.to}
            onClick={() => {
              setError(null)
              setPending(action)
            }}
          >
            {action.label}
          </button>
        ))}
      </div>

      {pending && (
        <form
          className="stack status-confirm"
          onSubmit={(e) => {
            e.preventDefault()
            void apply(pending, note)
          }}
        >
          <label className="field">
            <span>
              {t('admin.statusCard.note')}{' '}
              {pending.needsNote ? t('admin.statusCard.required') : t('admin.statusCard.optional')}
            </span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} required={pending.needsNote} />
          </label>
          <div className="button-row">
            <button type="submit" className="button button--primary" disabled={busy || (pending.needsNote && !note.trim())}>
              {busy ? t('common.saving') : t('admin.statusCard.confirm', { action: pending.label })}
            </button>
            <button type="button" className="button" onClick={() => setPending(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
