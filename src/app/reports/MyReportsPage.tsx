import { useTranslation } from 'react-i18next'
import { Construction, Siren } from 'lucide-react'
import { CategoryList } from '../../components/icons/CategoryLabel'
import { VoteCounts } from '../../components/reports/VoteCounts'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../../components/reports/StatusBadge'
import { ReportTypeBadge } from '../../components/reports/ReportTypeBadge'
import { VerificationGate } from '../../components/VerificationGate'
import { useAuth } from '../../lib/auth/AuthContext'
import { formatRelative } from '../../lib/format'
import { fetchMyReports } from '../../lib/reports/api'
import { useOutbox } from '../../lib/reports/OutboxContext'
import { draftTypeAndCategories } from '../../lib/reports/reportTypes'
import { useReportUpdates } from '../../lib/reports/ReportUpdatesContext'
import { useAsyncData } from '../../lib/useAsyncData'

export function MyReportsPage() {
  const { t } = useTranslation()
  return (
    <section className="stack">
      <h1>{t('resident.myReports.title')}</h1>
      <OutboxList />
      <VerificationGate feature="reporting">
        <SubmittedList />
      </VerificationGate>
    </section>
  )
}

/** Drafts saved on this device that still need to be sent. */
export function OutboxList() {
  const { t } = useTranslation()
  const { drafts, sending, messages, retry, remove } = useOutbox()
  if (drafts.length === 0) return null

  return (
    <section className="card stack outbox" aria-labelledby="outbox-title">
      <h2 id="outbox-title">{t('resident.myReports.waitingTitle', { count: drafts.length })}</h2>
      <p className="muted small">{t('resident.myReports.waitingNote')}</p>
      <ul className="list">
        {drafts.map((draft) => {
          const isSending = sending.includes(draft.clientUuid)
          // Drafts saved before the two report types follow the same rule as the server.
          const { reportType, categories } = draftTypeAndCategories(draft)
          return (
            <li key={draft.clientUuid} className="list__item">
              <div>
                <strong>
                  <CategoryList categories={categories} />
                </strong>
                <ReportTypeBadge type={reportType} />
                <p className="small">{draft.description}</p>
                <p className="muted small">
                  {t('resident.myReports.savedAgo', { time: formatRelative(draft.createdAt) })}
                  {draft.photos.length > 0 && ` · ${t('resident.myReports.photoCount', { count: draft.photos.length })}`}
                  {draft.video && ` · ${t('resident.myReports.videoCount')}`}
                </p>
                {messages[draft.clientUuid] && <p className="field-error small">{messages[draft.clientUuid]}</p>}
              </div>
              <div className="list__actions">
                <button
                  type="button"
                  className="button button--primary button--small"
                  disabled={isSending}
                  onClick={() => void retry(draft.clientUuid)}
                >
                  {isSending ? t('resident.myReports.sending') : t('common.retry')}
                </button>
                <button
                  type="button"
                  className="button button--small"
                  disabled={isSending}
                  onClick={() => {
                    if (window.confirm(t('resident.myReports.deleteConfirm'))) void remove(draft.clientUuid)
                  }}
                >
                  {t('common.delete')}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function SubmittedList() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { drafts } = useOutbox()
  const { version, unreadReportIds } = useReportUpdates()
  const userId = session?.user.id ?? ''
  // Reload when the outbox shrinks (a draft was just sent) and when a
  // report update arrives (Realtime), so statuses change while the page is open.
  const { data, error, loading, reload } = useAsyncData(() => fetchMyReports(), [userId, drafts.length, version])

  if (loading && !data) return <p role="status">{t('resident.myReports.loading')}</p>
  if (error)
    return (
      <div className="alert alert--error" role="alert">
        <p>{error}</p>
        <button type="button" className="button button--small" onClick={reload}>
          {t('common.tryAgain')}
        </button>
      </div>
    )
  if (!data || data.length === 0)
    return (
      <div className="card">
        <p>{t('resident.myReports.empty')}</p>
        <div className="button-row">
          <Link to="/app/report/emergency" className="button button--danger">
            <Siren size={18} aria-hidden="true" />
            {t('resident.home.reportEmergency')}
          </Link>
          <Link to="/app/report/issue" className="button button--primary">
            <Construction size={18} aria-hidden="true" />
            {t('resident.home.reportIssue')}
          </Link>
        </div>
      </div>
    )

  return (
    <ul className="list" aria-label={t('resident.myReports.listLabel')}>
      {data.map((report) => (
        <li key={report.id}>
          <Link to={`/app/reports/${report.id}`} className="list__item list__item--link card">
            <div>
              <strong>
                <CategoryList categories={report.categories} />
              </strong>
              <p className="small clamp-2">{report.description}</p>
              <p className="muted small">
                {formatRelative(report.created_at)} · <VoteCounts confirms={report.confirm_count} disputes={report.dispute_count} compact />
              </p>
            </div>
            <span className="report-badges">
              <ReportTypeBadge type={report.report_type} />
              <StatusBadge status={report.status} />
              {unreadReportIds.includes(report.id) && (
                <span className="badge badge--new">{t('resident.myReports.newUpdate')}</span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
