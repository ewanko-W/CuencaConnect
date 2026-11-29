import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { RouteStatusBadge } from '../../components/reports/RouteStatusBadge'
import { removeRoute, reviewReport, routeReport } from '../../lib/admin/api'
import { canRoute, reviewActions, type ReviewAction } from '../../lib/admin/reviewActions'
import type { AdminOffice, AdminReportDetail, AdminRoute, RouteHistoryEntry } from '../../lib/admin/types'
import { formatDateTime, formatRelative } from '../../lib/format'
import type { RouteStatus } from '../../lib/reports/types'
import { translateServerError } from '../../lib/serverErrors'

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? translateServerError(err.message) : fallback
}

/** Accept, reject, mark as duplicate, or reopen. Reasons are shown to the resident. */
export function ReviewCard({ report, onDone }: { report: AdminReportDetail; onDone: () => void }) {
  const { t } = useTranslation()
  const actions = reviewActions(report.review_status)
  const [pending, setPending] = useState<ReviewAction | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function apply(event: FormEvent) {
    event.preventDefault()
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      await reviewReport(report.id, pending.to, reason.trim())
      setPending(null)
      setReason('')
      onDone()
    } catch (err) {
      setError(errorText(err, t('admin.review.failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="review-title">
      <h2 id="review-title">{t('admin.review.title')}</h2>
      <p className="small">
        <strong>{t('admin.review.current', { state: t(`admin.review.state.${report.review_status}`) })}</strong>
        {report.review_reason && <> · {report.review_reason}</>}
      </p>
      {report.review_status === 'pending' && <p className="muted small">{t('admin.review.acceptHint')}</p>}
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
        <form className="stack status-confirm" onSubmit={apply}>
          <label className="field">
            <span>{pending.needsReason ? t('admin.review.reasonRequired') : t('admin.review.reason')}</span>
            <textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required={pending.needsReason}
            />
          </label>
          <div className="button-row">
            <button
              type="submit"
              className="button button--primary"
              disabled={busy || (pending.needsReason && !reason.trim())}
            >
              {busy ? t('common.saving') : t('admin.review.confirm', { action: pending.label })}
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

/**
 * The offices on a report (status, reasons, Remove while still new) and a
 * form to send it to more offices. Triage suggestions are preselected while
 * no office is working on the report.
 */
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
  const current = report.adminRoutes.filter((r) => !r.removed_at)
  const removed = report.adminRoutes.filter((r) => r.removed_at)
  const working = new Set(current.filter((r) => r.status !== 'returned').map((r) => r.office_id))
  const initial =
    working.size === 0
      ? report.suggested_office_ids.filter((id) => offices.length === 0 || offices.some((o) => o.id === id))
      : []
  const [selected, setSelected] = useState<number[]>(initial)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const routable = canRoute(report.review_status)

  function toggle(id: number) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const ids = selected.filter((id) => !working.has(id))
    if (ids.length === 0) {
      setError(t('admin.routing.selectAtLeastOne'))
      return
    }
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      await routeReport(report.id, ids, note.trim())
      const names = offices.filter((o) => ids.includes(o.id)).map((o) => o.name)
      setDone(t('admin.routing.sentTo', { offices: names.join(', ') }))
      setSelected([])
      setNote('')
      onDone()
    } catch (err) {
      setError(errorText(err, t('admin.routing.failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="routing-title">
      <h2 id="routing-title">{t('admin.routing.title')}</h2>
      {current.length === 0 ? (
        <p className="small">
          <strong className="text-critical">{t('admin.routing.noRoutes')}</strong>
        </p>
      ) : (
        <ul className="route-list" aria-label={t('admin.routing.tableLabel')}>
          {current.map((route) => (
            <RouteItem key={route.office_id} reportId={report.id} route={route} onDone={onDone} />
          ))}
        </ul>
      )}
      {removed.length > 0 && (
        <ul className="muted small route-removed">
          {removed.map((r) => (
            <li key={r.office_id}>
              <s>{r.office_name}</s> · {t('admin.routing.removed', { reason: r.removal_reason ?? '' })}
            </li>
          ))}
        </ul>
      )}
      {report.suggested_offices.length > 0 && (
        <p className="muted small">
          {t('admin.routing.suggests', { offices: report.suggested_offices.map((o) => o.name).join(', ') })}
        </p>
      )}

      {routable ? (
        <form className="stack" onSubmit={submit} aria-label={t('admin.routing.add')}>
          <fieldset className="checkbox-grid">
            <legend>{t('admin.routing.add')}</legend>
            {offices.map((o) => {
              const on = working.has(o.id)
              return (
                <label key={o.id} className="checkbox">
                  <input
                    type="checkbox"
                    checked={on || selected.includes(o.id)}
                    disabled={on}
                    onChange={() => toggle(o.id)}
                  />
                  <span>
                    {o.name} ({o.code})
                    {report.suggested_office_ids.includes(o.id) && t('admin.routing.suggestedTag')}
                    {on && t('admin.routing.alreadyOn')}
                  </span>
                </label>
              )
            })}
          </fieldset>
          <label className="field">
            <span>{t('admin.routing.note')}</span>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="button button--primary" disabled={busy}>
            {busy ? t('admin.routing.routing') : t('admin.routing.route')}
          </button>
        </form>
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
    </section>
  )
}

function RouteItem({ reportId, route, onDone }: { reportId: string; route: AdminRoute; onDone: () => void }) {
  const { t } = useTranslation()
  const [removing, setRemoving] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await removeRoute(reportId, route.office_id, reason.trim())
      setRemoving(false)
      onDone()
    } catch (err) {
      setError(errorText(err, t('admin.routing.failed')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <li className="route-list__item">
      <div className="route-list__head">
        <strong>{route.office_name}</strong>
        <RouteStatusBadge status={route.status as RouteStatus} />
      </div>
      <p className="muted small">
        {t('admin.routing.since')} {formatRelative(route.updated_at)}
      </p>
      {route.status === 'returned' && route.return_reason && (
        <p className="small text-critical">{t('admin.routing.returnedReason', { reason: route.return_reason })}</p>
      )}
      <div>
        {route.status === 'new' && !removing && (
          <button
            type="button"
            className="button button--small button--danger"
            aria-label={t('admin.routing.removeLabel', { office: route.office_name })}
            onClick={() => setRemoving(true)}
          >
            {t('admin.routing.remove')}
          </button>
        )}
        {removing && (
          <form className="stack" onSubmit={remove}>
            <label className="field">
              <span className="small">{t('admin.routing.removeReason', { office: route.office_name })}</span>
              <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </label>
            <div className="button-row">
              <button type="submit" className="button button--small button--danger" disabled={busy || !reason.trim()}>
                {t('admin.routing.confirmRemove')}
              </button>
              <button type="button" className="button button--small" onClick={() => setRemoving(false)}>
                {t('common.cancel')}
              </button>
            </div>
            {error && (
              <p className="alert alert--error small" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </li>
  )
}

/** Everything that happened to the routing, with who, when, and why (admins only). */
export function RouteHistory({ entries }: { entries: RouteHistoryEntry[] }) {
  const { t } = useTranslation()
  const routeLabel = (status: string | null) => (status ? t(`routeStatus.${status as RouteStatus}`) : '')
  return (
    <section className="card" aria-labelledby="history-title">
      <h2 id="history-title">{t('admin.history.title')}</h2>
      {entries.length === 0 ? (
        <p className="muted small">{t('admin.history.empty')}</p>
      ) : (
        <ol className="routing-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>
                {t(`admin.history.event.${entry.event}`, {
                  office: entry.office?.name ?? '',
                  from: routeLabel(entry.from_status),
                  to: routeLabel(entry.to_status),
                })}
              </strong>
              <span className="muted small">
                {' '}
                · {formatDateTime(entry.created_at)}
                {entry.actor && ` · ${t('admin.history.by', { name: entry.actor.display_name })}`}
              </span>
              {entry.note && <p className="small">{entry.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
