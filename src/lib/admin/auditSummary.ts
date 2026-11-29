import i18n from '../../i18n'
import type { AuditEntry } from './types'

function withNote(text: string, note: unknown): string {
  return note ? text + i18n.t('admin.audit.summary.note', { note: String(note) }) : text
}

/** One-line human summary of what changed. Stored values (terms, titles, notes) are shown as entered. */
export function summarize(entry: AuditEntry): string {
  const n = entry.new_data ?? {}
  const o = entry.old_data ?? {}
  const t = i18n.t
  switch (entry.action) {
    case 'report.routed':
      return withNote(t('admin.audit.summary.routed', { office: String(n.assigned_office_id) }), n.note)
    case 'report.status_changed':
      return withNote(t('admin.audit.summary.statusChanged', { from: String(o.status), to: String(n.status) }), n.note)
    case 'alerts.insert':
      return t('admin.audit.summary.broadcast', { level: String(n.level), title: String(n.title) })
    case 'keywords.insert':
      return t('admin.audit.summary.keywordAdded', {
        term: String(n.term),
        lang: String(n.lang),
        severity: String(n.severity),
      })
    case 'keywords.delete':
      return t('admin.audit.summary.keywordDeleted', { term: String(o.term), lang: String(o.lang) })
    default: {
      const changed = Object.keys(n).filter((k) => k !== 'updated_at' && JSON.stringify(n[k]) !== JSON.stringify(o[k]))
      return changed.length ? t('admin.audit.summary.changed', { fields: changed.join(', ') }) : entry.action
    }
  }
}
