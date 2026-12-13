import { ArrowLeftRight, Siren } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CategoryPicker } from '../../components/reports/CategoryPicker'
import { ReportTypeBadge } from '../../components/reports/ReportTypeBadge'
import { reclassifyReport } from '../../lib/admin/api'
import { ACTIVE_STATUSES } from '../../lib/admin/filters'
import type { AdminReportDetail } from '../../lib/admin/types'
import type { ReportCategory, ReportType } from '../../lib/reports/types'
import { translateServerError } from '../../lib/serverErrors'

/**
 * Moves a report to the other type (reclassify_report). Allowed only while
 * the report is open and no office is working on it (every route removed
 * or returned); the database enforces the same rules. A Community Issue
 * that triage marked critical gets a prominent "Reclassify as Emergency".
 */
export function ReclassifyCard({ report, onDone }: { report: AdminReportDetail; onDone: () => void }) {
  const { t } = useTranslation()
  const titleId = useId()
  const newType: ReportType = report.report_type === 'emergency' ? 'community_issue' : 'emergency'
  const newTypeLabel = t(`reportTypes.${newType}`)
  const urgent = report.report_type === 'community_issue' && report.is_critical
  const open = ACTIVE_STATUSES.includes(report.status)
  const working = report.adminRoutes.some((r) => !r.removed_at && r.status !== 'returned')
  const allowed = open && !working

  const [editing, setEditing] = useState(false)
  const [categories, setCategories] = useState<ReportCategory[]>([])
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await reclassifyReport(report.id, newType, categories, reason.trim())
      setDone(t('admin.reclassify.done', { type: newTypeLabel }))
      setEditing(false)
      setCategories([])
      setReason('')
      onDone()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.reclassify.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`card stack${urgent ? ' reclassify--urgent' : ''}`} aria-labelledby={titleId}>
      <h2 id={titleId}>{t('admin.reclassify.title')}</h2>
      <p className="small with-icon">
        <span>{t('admin.reclassify.current')}</span>
        <ReportTypeBadge type={report.report_type} />
      </p>
      {urgent && <p className="small text-critical">{t('admin.reclassify.criticalHint')}</p>}
      <p className="muted small">{t('admin.reclassify.intro')}</p>
      {!open && <p className="muted small">{t('admin.reclassify.closed')}</p>}
      {open && working && <p className="alert alert--warning small">{t('admin.reclassify.blocked')}</p>}

      {!editing && (
        <div>
          <button
            type="button"
            className={`button${urgent ? ' button--critical' : ''}`}
            disabled={!allowed}
            onClick={() => {
              setDone(null)
              setError(null)
              setEditing(true)
            }}
          >
            {urgent ? <Siren size={18} aria-hidden="true" /> : <ArrowLeftRight size={18} aria-hidden="true" />}
            {t('admin.reclassify.start', { type: newTypeLabel })}
          </button>
        </div>
      )}

      {editing && (
        <form className="stack status-confirm" onSubmit={submit} aria-label={t('admin.reclassify.start', { type: newTypeLabel })}>
          <CategoryPicker
            legend={t('admin.reclassify.categories', { type: newTypeLabel })}
            type={newType}
            value={categories}
            onChange={setCategories}
          />
          <label className="field">
            <span>{t('admin.reclassify.reason')}</span>
            <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required />
          </label>
          <div className="button-row">
            <button
              type="submit"
              className="button button--primary"
              disabled={busy || categories.length === 0 || !reason.trim()}
            >
              {busy ? t('admin.reclassify.moving') : t('admin.reclassify.confirm', { type: newTypeLabel })}
            </button>
            <button type="button" className="button" onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </form>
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
