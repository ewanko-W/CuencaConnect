import { Download, Eraser, Power, RefreshCw, Timer, TriangleAlert } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { REPORT_TYPES } from '../../lib/reports/types'
import { TimingSettingsPanel } from '../../components/timing/TimingSettingsPanel'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import {
  clearTimingLog,
  fetchGpsTestReports,
  fetchTimingEvents,
  fetchTimingSettings,
  setTimingLogEnabled,
} from '../../lib/timing/adminApi'
import {
  buildAlertRows,
  buildReportTrials,
  filterTrialsByType,
  type ReportTypeFilter,
  summaryRows,
  transmissionByNetwork,
  type TimingNetwork,
} from '../../lib/timing/analysis'
import { downloadCsv } from '../../lib/timing/csv'
import { alertsCsv, csvFileName, gpsCsv, reportsCsv, summaryCsv, transmissionCsv } from '../../lib/timing/exports'
import { refreshTiming } from '../../lib/timing/logger'
import { useAsyncData } from '../../lib/useAsyncData'

/** Trials needed per condition (Chapter III). */
export const TRIALS_TARGET = 30

function useFormatters() {
  const { t, i18n } = useTranslation()
  return useMemo(() => {
    const clock = new Intl.DateTimeFormat(i18n.language === 'fil' ? 'fil-PH' : 'en-PH', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      hour12: false,
    })
    return {
      time: (ms: number | null) => (ms === null ? '—' : clock.format(ms)),
      secs: (value: number | null) => (value === null ? '—' : t('admin.timing.seconds', { value: value.toFixed(3) })),
      network: (network: TimingNetwork | 'all') => t(network === 'all' ? 'admin.timing.allNetworks' : `timing.network.${network}`),
    }
  }, [i18n.language, t])
}

function Interval({ value }: { value: number | null }) {
  const { t } = useTranslation()
  const f = useFormatters()
  if (value === null || value >= 0) return <>{f.secs(value)}</>
  return (
    <span className="timing-negative" title={t('admin.timing.negativeHint')}>
      <TriangleAlert size={14} aria-hidden="true" /> {f.secs(value)}
      <span className="visually-hidden"> {t('admin.timing.negativeHint')}</span>
    </span>
  )
}

function TableCard({
  id,
  title,
  hint,
  onExport,
  children,
}: {
  id: string
  title: string
  hint: string
  onExport: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <section className="card stack" aria-labelledby={id}>
      <div className="timing-card__head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="button button--small with-icon" aria-describedby={id} onClick={onExport}>
          <Download size={16} aria-hidden="true" />
          {t('admin.timing.exportCsv')}
        </button>
      </div>
      <p className="small muted">{hint}</p>
      <div className="table-wrap">{children}</div>
    </section>
  )
}

export function TimingPage() {
  const { t } = useTranslation()
  const f = useFormatters()
  const settings = useAsyncData(fetchTimingSettings, [])
  const events = useAsyncData(fetchTimingEvents, [])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [reportType, setReportType] = useState<ReportTypeFilter>('all')
  const allTrials = useMemo(() => buildReportTrials(events.data ?? []), [events.data])
  // The Report Type filter: summary (report intervals), transmission, and report tables.
  const trials = useMemo(() => filterTrialsByType(allTrials, reportType), [allTrials, reportType])
  const alerts = useMemo(() => buildAlertRows(events.data ?? []), [events.data])
  const transmission = useMemo(() => transmissionByNetwork(trials), [trials])
  const summary = useMemo(() => summaryRows(trials, alerts), [trials, alerts])
  const on = settings.data?.timing_log_enabled ?? false

  async function run(action: () => Promise<string | null>) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      setMessage(await action())
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('common.somethingWentWrong'))
    } finally {
      setBusy(false)
    }
  }

  const toggle = () =>
    run(async () => {
      await setTimingLogEnabled(!on)
      settings.reload()
      await refreshTiming({ resync: true })
      return t(on ? 'admin.timing.turnedOff' : 'admin.timing.turnedOn')
    })

  const clear = () => {
    if (!window.confirm(t('admin.timing.clearConfirm'))) return
    void run(async () => {
      const count = await clearTimingLog()
      events.reload()
      return t('admin.timing.cleared', { count })
    })
  }

  const exportGps = () =>
    run(async () => {
      downloadCsv(csvFileName('gps-reports'), gpsCsv(await fetchGpsTestReports()))
      return null
    })

  return (
    <section className="stack">
      <header className="page-header">
        <h1 className="with-icon">
          <Timer size={26} aria-hidden="true" />
          <span>{t('admin.timing.title')}</span>
        </h1>
        <p className="muted">{t('admin.timing.intro')}</p>
      </header>

      <section className="card stack" aria-labelledby="timing-status">
        <h2 id="timing-status">{t(on ? 'admin.timing.statusOn' : 'admin.timing.statusOff')}</h2>
        <p className="small">{t(on ? 'admin.timing.statusOnHint' : 'admin.timing.statusOffHint')}</p>
        {settings.data && (
          <p className="small muted">{t('admin.timing.lastChanged', { when: formatDateTime(settings.data.updated_at) })}</p>
        )}
        <div className="button-row">
          <button
            type="button"
            className={`button with-icon${on ? '' : ' button--primary'}`}
            disabled={busy || !settings.data}
            onClick={() => void toggle()}
          >
            <Power size={18} aria-hidden="true" />
            {t(on ? 'admin.timing.turnOff' : 'admin.timing.turnOn')}
          </button>
          <button type="button" className="button with-icon" disabled={busy} onClick={events.reload}>
            <RefreshCw size={18} aria-hidden="true" />
            {t('admin.timing.refresh')}
          </button>
          <button type="button" className="button button--danger with-icon" disabled={busy} onClick={clear}>
            <Eraser size={18} aria-hidden="true" />
            {t('admin.timing.clear')}
          </button>
        </div>
        {message && (
          <p className="alert alert--success" role="status">
            {message}
          </p>
        )}
        {(error ?? settings.error ?? events.error) && (
          <p className="alert alert--error" role="alert">
            {error ?? settings.error ?? events.error}
          </p>
        )}
        <p className="small muted">{t('admin.timing.eventCount', { count: events.data?.length ?? 0 })}</p>
      </section>

      <TimingSettingsPanel />

      <section className="card stack" aria-label={t('admin.timing.reportTypeFilter')}>
        <label className="field field--inline">
          <span>{t('admin.timing.reportTypeFilter')}</span>
          <select value={reportType} onChange={(e) => setReportType(e.target.value as ReportTypeFilter)}>
            <option value="all">{t('admin.timing.allReportTypes')}</option>
            {REPORT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`reportTypes.${type}`)}
              </option>
            ))}
          </select>
        </label>
        <p className="small muted">{t('admin.timing.typeFilterHint')}</p>
      </section>

      <TableCard
        id="timing-summary"
        title={t('admin.timing.summaryTitle')}
        hint={t('admin.timing.summaryHint', { count: summary.excludedQueued })}
        onExport={() => downloadCsv(csvFileName('summary'), summaryCsv(summary.rows, summary.excludedQueued, reportType))}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('admin.timing.colInterval')}</th>
              <th scope="col">{t('admin.timing.colNetwork')}</th>
              <th scope="col">{t('admin.timing.colTrials')}</th>
              <th scope="col">{t('admin.timing.colMean')}</th>
              <th scope="col">{t('admin.timing.colSd')}</th>
              <th scope="col">{t('admin.timing.colMin')}</th>
              <th scope="col">{t('admin.timing.colMax')}</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((r) => (
              <tr key={`${r.interval}-${r.network}`}>
                <th scope="row">{t(`admin.timing.intervals.${r.interval}`)}</th>
                <td>{f.network(r.network)}</td>
                <td>{r.n}</td>
                <td>{f.secs(r.mean)}</td>
                <td>{f.secs(r.sd)}</td>
                <td>{f.secs(r.min)}</td>
                <td>{f.secs(r.max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableCard>

      <TableCard
        id="timing-transmission"
        title={t('admin.timing.transmissionTitle')}
        hint={t('admin.timing.transmissionHint', { count: TRIALS_TARGET })}
        onExport={() => downloadCsv(csvFileName('transmission'), transmissionCsv(transmission))}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('admin.timing.colNetwork')}</th>
              <th scope="col">{t('admin.timing.colAttempts')}</th>
              <th scope="col">{t('admin.timing.colSuccesses')}</th>
              <th scope="col">{t('admin.timing.colFailures')}</th>
              <th scope="col">{t('admin.timing.colQueued')}</th>
              <th scope="col">{t('admin.timing.colDeliveredLater')}</th>
              <th scope="col">{t('admin.timing.colNoResult')}</th>
              <th scope="col">{t('admin.timing.colSuccessRate')}</th>
              <th scope="col">{t('admin.timing.colTarget')}</th>
            </tr>
          </thead>
          <tbody>
            {transmission.map((r) => (
              <tr key={r.network}>
                <th scope="row">{f.network(r.network)}</th>
                <td>{r.attempts}</td>
                <td>{r.successes}</td>
                <td>{r.failures}</td>
                <td>{r.queued}</td>
                <td>{r.deliveredLater}</td>
                <td>{r.noResult}</td>
                <td>{r.successRate === null ? '—' : `${(r.successRate * 100).toFixed(1)}%`}</td>
                <td className="small">
                  {r.attempts >= TRIALS_TARGET
                    ? t('admin.timing.targetMet')
                    : t('admin.timing.targetMissing', { count: TRIALS_TARGET - r.attempts })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableCard>

      <TableCard
        id="timing-reports"
        title={t('admin.timing.reportsTitle')}
        hint={t('admin.timing.reportsHint')}
        onExport={() => downloadCsv(csvFileName('reports'), reportsCsv(trials))}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('admin.timing.colTrial')}</th>
              <th scope="col">{t('admin.timing.colReportType')}</th>
              <th scope="col">{t('admin.timing.colDevice')}</th>
              <th scope="col">{t('admin.timing.colResult')}</th>
              <th scope="col">{t('admin.timing.colTapped')}</th>
              <th scope="col">{t('admin.timing.colStored')}</th>
              <th scope="col">{t('admin.timing.colDashboard')}</th>
              <th scope="col">{t('admin.timing.colBanner')}</th>
              <th scope="col">{t('admin.timing.intervals.sendToStored')}</th>
              <th scope="col">{t('admin.timing.intervals.storedToDashboard')}</th>
              <th scope="col">{t('admin.timing.intervals.sendToDashboard')}</th>
              <th scope="col">{t('admin.timing.intervals.storedToBanner')}</th>
            </tr>
          </thead>
          <tbody>
            {trials.map((trial, index) => (
              <tr key={trial.key}>
                <th scope="row">{index + 1}</th>
                <td className="small">
                  {trial.reportType ? t(`reportTypes.${trial.reportType}`) : t('admin.timing.typeNotRecorded')}
                </td>
                <td>
                  {trial.device ?? '—'}
                  <div className="muted small">{f.network(trial.network)}</div>
                </td>
                <td className="small">
                  {t(`admin.timing.outcome.${trial.outcome}`)}
                  {trial.errorType && <div className="muted">{t(`admin.timing.errorType.${trial.errorType}`)}</div>}
                </td>
                <td className="nowrap">{f.time(trial.tappedAt)}</td>
                <td className="nowrap">{f.time(trial.storedAt)}</td>
                <td className="nowrap">{f.time(trial.dashboardAt)}</td>
                <td className="nowrap">{f.time(trial.bannerAt)}</td>
                <td className="nowrap"><Interval value={trial.sendToStored} /></td>
                <td className="nowrap"><Interval value={trial.storedToDashboard} /></td>
                <td className="nowrap"><Interval value={trial.sendToDashboard} /></td>
                <td className="nowrap"><Interval value={trial.storedToBanner} /></td>
              </tr>
            ))}
            {trials.length === 0 && (
              <tr>
                <td colSpan={12} className="muted">{t('admin.timing.noTrials')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableCard>

      <TableCard
        id="timing-alerts"
        title={t('admin.timing.alertsTitle')}
        hint={t('admin.timing.alertsHint')}
        onExport={() => downloadCsv(csvFileName('alerts'), alertsCsv(alerts))}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('admin.timing.colAlert')}</th>
              <th scope="col">{t('admin.timing.colDevice')}</th>
              <th scope="col">{t('admin.timing.colCreated')}</th>
              <th scope="col">{t('admin.timing.colPush')}</th>
              <th scope="col">{t('admin.timing.colShown')}</th>
              <th scope="col">{t('admin.timing.intervals.createdToPush')}</th>
              <th scope="col">{t('admin.timing.intervals.createdToShown')}</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((row) => (
              <tr key={`${row.alertId}-${row.device ?? ''}-${row.network}`}>
                <th scope="row">
                  <code>{row.alertId.slice(0, 8)}</code>
                </th>
                <td>
                  {row.device ?? '—'}
                  {row.shownAt !== null && <div className="muted small">{f.network(row.network)}</div>}
                </td>
                <td className="nowrap">{f.time(row.createdAt)}</td>
                <td className="nowrap">{f.time(row.pushAt)}</td>
                <td className="nowrap">{f.time(row.shownAt)}</td>
                <td className="nowrap"><Interval value={row.createdToPush} /></td>
                <td className="nowrap"><Interval value={row.createdToShown} /></td>
              </tr>
            ))}
            {alerts.length === 0 && (
              <tr>
                <td colSpan={7} className="muted">{t('admin.timing.noAlerts')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableCard>

      <section className="card stack" aria-labelledby="timing-gps">
        <h2 id="timing-gps">{t('admin.timing.gpsTitle')}</h2>
        <p className="small">{t('admin.timing.gpsHint')}</p>
        <div>
          <button type="button" className="button with-icon" disabled={busy} onClick={() => void exportGps()}>
            <Download size={18} aria-hidden="true" />
            {t('admin.timing.gpsExport')}
          </button>
        </div>
      </section>
    </section>
  )
}
