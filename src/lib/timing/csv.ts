/**
 * CSV for Excel: UTF-8 with a byte order mark (so Excel reads Filipino
 * characters correctly), CRLF line endings, and RFC 4180 quoting. Text that
 * starts with =, +, -, or @ is prefixed with an apostrophe so a device label
 * can never run as a formula (CSV injection); numbers are left as numbers.
 */
export type CsvCell = string | number | boolean | null | undefined

const BOM = '﻿'

function cell(value: CsvCell): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  let text = value
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return BOM + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** A time as an ISO 8601 string (UTC), or empty. */
export function isoTime(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString()
}

/** Seconds rounded to milliseconds, or empty. */
export function secondsCell(value: number | null): number | null {
  return value === null ? null : Math.round(value * 1000) / 1000
}

/** Starts a download of the CSV in the browser. */
export function downloadCsv(fileName: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
