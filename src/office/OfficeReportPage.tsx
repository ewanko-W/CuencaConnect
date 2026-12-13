import { ArrowLeft, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Marker } from 'react-leaflet'
import { Link, useParams } from 'react-router-dom'
import { CategoryList } from '../components/icons/CategoryLabel'
import { BaseMap } from '../components/map/BaseMap'
import { pinIcon } from '../components/map/pinIcon'
import { CommunityBadge } from '../components/reports/CommunityBadge'
import { RouteHistory } from '../components/reports/RouteHistory'
import { RouteStatusBadge } from '../components/reports/RouteStatusBadge'
import { StatusBadge } from '../components/reports/StatusBadge'
import { StatusTimeline } from '../components/reports/StatusTimeline'
import { VoteCounts } from '../components/reports/VoteCounts'
import { formatDateTime } from '../lib/format'
import { addRemark, fetchOfficeReport, returnReport, setRouteStatus } from '../lib/office/api'
import { canReturn, routeActions, type RouteAction } from '../lib/office/routeActions'
import type { OfficeReportDetail } from '../lib/office/types'
import { translateServerError } from '../lib/serverErrors'
import { useAsyncData } from '../lib/useAsyncData'

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? translateServerError(err.message) : fallback
}

/** /office/reports/:id: a report routed to the office, and the office's own work on it. */
export function OfficeReportPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const report = useAsyncData(() => fetchOfficeReport(id), [id])
  const r = report.data

  return (
    <section className="stack">
      <Link to="/office" className="back-link">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('office.report.back')}
      </Link>

      {report.loading && !r && <p role="status">{t('office.report.loading')}</p>}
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
            <StatusBadge status={r.status} />
          </header>
          {r.is_critical && (
            <p className="alert alert--error with-icon" role="note">
              <TriangleAlert size={18} aria-hidden="true" />
              <span>{t('office.report.critical')}</span>
            </p>
          )}

          <div className="detail-grid">
            <div className="stack">
              <section className="card stack">
                <h2>{t('office.report.details')}</h2>
                <p className="lead">{r.description}</p>
                <dl className="details">
                  <dt>{t('office.report.reported')}</dt>
                  <dd>{formatDateTime(r.created_at)}</dd>
                  <dt>{t('office.report.barangay')}</dt>
                  <dd>{r.barangay?.name ?? t('common.notSet')}</dd>
                  <dt>{t('office.report.location')}</dt>
                  <dd>
                    {r.lat.toFixed(5)}, {r.lng.toFixed(5)}
                  </dd>
                  <dt>{t('office.report.community')}</dt>
                  <dd>
                    <VoteCounts confirms={r.confirm_count} disputes={r.dispute_count} />{' '}
                    <CommunityBadge status={r.community_status} showPending />
                  </dd>
                </dl>
              </section>

              <BaseMap center={{ lat: r.lat, lng: r.lng }} zoom={17} label={t('office.report.mapLabel')} className="map">
                <Marker position={[r.lat, r.lng]} icon={pinIcon(r.categories[0] ?? 'other_issue', r.is_critical ? 'critical' : 'default')} />
              </BaseMap>

              {r.video && (
                <section className="card">
                  <h2>{t('office.report.video')}</h2>
                  <video
                    className="video-player"
                    src={r.video.url}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={t('office.report.videoLabel')}
                  />
                </section>
              )}

              {r.photoUrls.length > 0 && (
                <section className="card">
                  <h2>{t('office.report.photos')}</h2>
                  <div className="photo-grid">
                    {r.photoUrls.map((url, i) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer">
                        <img src={url} alt={t('office.report.photoAlt', { number: i + 1 })} className="photo-thumb photo-thumb--large" />
                      </a>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="stack">
              <WorkCard key={`${r.myRoute?.status}-${r.myRoute?.updated_at}`} report={r} onDone={report.reload} />
              <section className="card stack" aria-labelledby="other-offices-title">
                <h2 id="other-offices-title">{t('office.report.otherOffices')}</h2>
                <ul className="list">
                  {r.routes.map((route) => (
                    <li key={route.office_id} className="office-progress">
                      <span>{route.office.name}</span>
                      <RouteStatusBadge status={route.status} />
                    </li>
                  ))}
                </ul>
              </section>
              <section className="card">
                <h2>{t('office.report.timeline')}</h2>
                <StatusTimeline status={r.status} events={r.events} />
              </section>
              <RouteHistory entries={r.history} title={t('office.report.history')} empty={t('office.report.historyEmpty')} />
            </div>
          </div>
        </>
      )}
    </section>
  )
}

/** The office's own status, the next steps, a remark, and Return with a reason. */
export function WorkCard({ report, onDone }: { report: OfficeReportDetail; onDone: () => void }) {
  const { t } = useTranslation()
  const route = report.myRoute
  const [pending, setPending] = useState<RouteAction | null>(null)
  const [remark, setRemark] = useState('')
  const [note, setNote] = useState('')
  const [returning, setReturning] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  if (!route) return null

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true)
    setMessage(null)
    try {
      await action()
      if (success) setMessage({ kind: 'success', text: success })
      onDone()
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, t('office.report.failed')) })
    } finally {
      setBusy(false)
    }
  }

  function applyStatus(event: FormEvent) {
    event.preventDefault()
    if (!pending) return
    void run(() => setRouteStatus(report.id, pending.to, remark.trim()))
  }

  function saveNote(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await addRemark(report.id, note.trim())
      setNote('')
    }, t('office.report.remarkSaved'))
  }

  function sendBack(event: FormEvent) {
    event.preventDefault()
    void run(() => returnReport(report.id, reason.trim()))
  }

  const actions = routeActions(route.status)

  return (
    <section className="card stack" aria-labelledby="work-title">
      <h2 id="work-title">{t('office.report.yourWork')}</h2>
      <p className="badge-row">
        <span className="small">{t('office.report.yourStatus')}</span>
        <RouteStatusBadge status={route.status} />
      </p>

      {route.status === 'returned' ? (
        <div className="stack">
          <p className="small">{t('office.report.returned', { reason: route.return_reason ?? '' })}</p>
          <p className="muted small">{t('office.report.returnedReadOnly')}</p>
        </div>
      ) : (
        <>
          <div className="button-row">
            {actions.map((action) => (
              <button
                key={action.to}
                type="button"
                className={`button${action.to === 'resolved' ? ' button--primary' : ''}`}
                disabled={busy}
                aria-pressed={pending?.to === action.to}
                onClick={() => {
                  setMessage(null)
                  setReturning(false)
                  setPending(action)
                }}
              >
                {action.label}
              </button>
            ))}
          </div>

          {pending && (
            <form className="stack status-confirm" onSubmit={applyStatus}>
              <label className="field">
                <span>{pending.needsRemark ? t('office.report.remarkRequired') : t('office.report.remarkOptional')}</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  required={pending.needsRemark}
                />
              </label>
              <div className="button-row">
                <button
                  type="submit"
                  className="button button--primary"
                  disabled={busy || (pending.needsRemark && !remark.trim())}
                >
                  {busy ? t('common.saving') : t('office.report.confirm', { action: pending.label })}
                </button>
                <button type="button" className="button" onClick={() => setPending(null)}>
                  {t('common.cancel')}
                </button>
              </div>
            </form>
          )}

          <form className="stack" onSubmit={saveNote} aria-label={t('office.report.addRemark')}>
            <label className="field">
              <span>{t('office.report.remark')}</span>
              <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button type="submit" className="button button--small" disabled={busy || !note.trim()}>
              {t('office.report.saveRemark')}
            </button>
          </form>

          {canReturn(route.status) &&
            (returning ? (
              <form className="stack status-confirm" onSubmit={sendBack} aria-label={t('office.report.return')}>
                <label className="field">
                  <span>{t('office.report.returnReason')}</span>
                  <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required />
                </label>
                <div className="button-row">
                  <button type="submit" className="button button--danger" disabled={busy || !reason.trim()}>
                    {t('office.report.confirmReturn')}
                  </button>
                  <button type="button" className="button" onClick={() => setReturning(false)}>
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="button button--small button--danger"
                onClick={() => {
                  setPending(null)
                  setReturning(true)
                }}
              >
                {t('office.report.return')}
              </button>
            ))}
        </>
      )}

      {message && (
        <p className={`alert alert--${message.kind} small`} role={message.kind === 'error' ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
    </section>
  )
}
