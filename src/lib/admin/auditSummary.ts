import i18n from '../../i18n'
import type { AuditEntry } from './types'

function withNote(text: string, note: unknown): string {
  return note ? text + i18n.t('admin.audit.summary.note', { note: String(note) }) : text
}

function list(value: unknown): string {
  return Array.isArray(value) ? value.join(', #') : String(value)
}

/** One-line human summary of what changed. Stored values (terms, titles, notes) are shown as entered. */
export function summarize(entry: AuditEntry): string {
  const n = entry.new_data ?? {}
  const o = entry.old_data ?? {}
  const t = i18n.t
  if (entry.action === 'app_settings.update' && n.timing_log_enabled !== o.timing_log_enabled) {
    return t(n.timing_log_enabled ? 'admin.audit.summary.timingOn' : 'admin.audit.summary.timingOff')
  }
  switch (entry.action) {
    case 'report.routed':
      // Before Batch 4 a report had one office (assigned_office_id).
      return n.added_office_ids
        ? withNote(t('admin.audit.summary.routedOffices', { offices: list(n.added_office_ids) }), n.note)
        : withNote(t('admin.audit.summary.routed', { office: String(n.assigned_office_id) }), n.note)
    case 'report.reviewed':
      return withNote(t('admin.audit.summary.reviewed', { from: String(o.review_status), to: String(n.review_status) }), n.reason)
    case 'report.route_removed':
      return withNote(t('admin.audit.summary.routeRemoved', { office: String(n.office_id) }), n.reason)
    case 'report.route_status_changed':
      return t('admin.audit.summary.routeStatusChanged', {
        office: String(n.office_id),
        from: String(o.status),
        to: String(n.status),
      })
    case 'report.returned':
      return withNote(t('admin.audit.summary.returned', { office: String(n.office_id) }), n.reason)
    case 'report.remark':
      return t('admin.audit.summary.remark', { office: String(n.office_id) })
    case 'report.status_changed':
      return withNote(t('admin.audit.summary.statusChanged', { from: String(o.status), to: String(n.status) }), n.note)
    case 'alerts.insert':
      return t('admin.audit.summary.broadcast', { level: String(n.level), title: String(n.title_en ?? n.title) })
    case 'keywords.insert':
      return t('admin.audit.summary.keywordAdded', {
        term: String(n.term),
        lang: String(n.lang),
        severity: String(n.severity),
      })
    case 'keywords.delete':
      return t('admin.audit.summary.keywordDeleted', { term: String(o.term), lang: String(o.lang) })
    case 'id_verification.submitted':
      return t('admin.audit.summary.idSubmitted', { type: String(n.id_type_id) })
    case 'id_verification.approved':
      return t('admin.audit.summary.idApproved')
    case 'id_verification.rejected':
      return withNote(t('admin.audit.summary.idRejected'), n.reason)
    case 'id_verification.image_viewed':
      return t(n.side === 'back' ? 'admin.audit.summary.idViewedBack' : 'admin.audit.summary.idViewedFront')
    case 'id_verification.images_purged':
      return t('admin.audit.summary.idPurged')
    case 'timing_events.clear':
      return t('admin.audit.summary.timingCleared', { count: Number(n.rows_deleted ?? 0) })
    default: {
      const changed = Object.keys(n).filter((k) => k !== 'updated_at' && JSON.stringify(n[k]) !== JSON.stringify(o[k]))
      return changed.length ? t('admin.audit.summary.changed', { fields: changed.join(', ') }) : entry.action
    }
  }
}
