import type { SupabaseClient } from '@supabase/supabase-js'
import i18n, { currentLanguage, localeFor } from '../../i18n'
import { supabase } from '../supabaseClient'
import type { CharterOffice, ServiceDetail, ServiceInput, ServiceSummary } from './types'

const OFFICE_COLUMNS = 'id, code, name, hotline, contact_info, office_hours, contact_numbers'

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** "Free" for 0, "PHP 1,500.00" style currency otherwise, '' when no fee is listed. */
export function formatFee(amount: number | string | null): string {
  if (amount === null || amount === '') return ''
  const value = Number(amount)
  if (!Number.isFinite(value)) return ''
  if (value === 0) return i18n.t('resident.services.free')
  return new Intl.NumberFormat(localeFor(currentLanguage()), { style: 'currency', currency: 'PHP' }).format(value)
}

/** Splits contact numbers typed one per line or separated by commas. */
export function parseContactNumbers(text: string): string[] {
  return text
    .split(/[\n,;]/)
    .map((n) => n.trim())
    .filter(Boolean)
}

const PHONE = /^[0-9(+][0-9 ()+-]*[0-9]$/

/** Returns a translated error, or null when the contact details can be saved. */
export function validateOfficeContact(hours: string, numbers: string[]): string | null {
  const h = hours.trim()
  if (h && (h.length < 3 || h.length > 200)) return i18n.t('admin.services.errors.hours')
  if (numbers.length > 5) return i18n.t('admin.services.errors.tooManyNumbers')
  if (numbers.some((n) => n.length < 3 || n.length > 40 || !PHONE.test(n))) return i18n.t('admin.services.errors.number')
  return null
}

const MONEY = /^\d{1,8}(\.\d{1,2})?$/

/** Returns a translated error, or null when the service can be saved. */
export function validateService(input: ServiceInput): string | null {
  const name = input.name.trim()
  if (name.length < 3 || name.length > 150) return i18n.t('admin.services.errors.name')
  const description = input.description.trim()
  if (description.length < 10 || description.length > 2000) return i18n.t('admin.services.errors.description')
  if (input.feeAmount.trim() && !MONEY.test(input.feeAmount.trim())) return i18n.t('admin.services.errors.fee')
  if (input.sortOrder.trim() && !/^\d{1,4}$/.test(input.sortOrder.trim())) return i18n.t('admin.services.errors.sortOrder')
  if (input.requirements.length > 30 || input.steps.length > 30) return i18n.t('admin.services.errors.tooManyItems')
  if (input.requirements.some((r) => r.requirement.trim().length < 2)) return i18n.t('admin.services.errors.requirement')
  if (input.steps.some((s) => s.clientStep.trim().length < 2)) return i18n.t('admin.services.errors.step')
  if (input.steps.some((s) => s.stepFee.trim() && !MONEY.test(s.stepFee.trim()))) return i18n.t('admin.services.errors.fee')
  return null
}

export function emptyService(officeId: number): ServiceInput {
  return {
    id: null,
    officeId,
    name: '',
    description: '',
    whoMayAvail: '',
    feeAmount: '',
    feeNote: '',
    processingTime: '',
    isPublished: false,
    sortOrder: '0',
    requirements: [],
    steps: [],
  }
}

export function serviceInput(s: ServiceDetail): ServiceInput {
  return {
    id: s.id,
    officeId: s.office_id,
    name: s.name,
    description: s.description,
    whoMayAvail: s.who_may_avail ?? '',
    feeAmount: s.fee_amount === null ? '' : String(s.fee_amount),
    feeNote: s.fee_note ?? '',
    processingTime: s.processing_time ?? '',
    isPublished: s.is_published,
    sortOrder: String(s.sort_order),
    requirements: s.requirements.map((r) => ({ requirement: r.requirement, whereToSecure: r.where_to_secure ?? '' })),
    steps: s.steps.map((st) => ({
      clientStep: st.client_step,
      officeAction: st.office_action ?? '',
      stepFee: st.step_fee === null ? '' : String(st.step_fee),
      duration: st.duration ?? '',
      responsibleUnit: st.responsible_unit ?? '',
    })),
  }
}

/** Arguments of save_office_service() for a form. */
export function saveServiceArgs(input: ServiceInput) {
  return {
    p_service: {
      id: input.id ?? '',
      office_id: String(input.officeId),
      name: input.name.trim(),
      description: input.description.trim(),
      who_may_avail: input.whoMayAvail.trim(),
      fee_amount: input.feeAmount.trim(),
      fee_note: input.feeNote.trim(),
      processing_time: input.processingTime.trim(),
      is_published: input.isPublished,
      sort_order: input.sortOrder.trim(),
    },
    p_requirements: input.requirements.map((r) => ({
      requirement: r.requirement.trim(),
      where_to_secure: r.whereToSecure.trim(),
    })),
    p_steps: input.steps.map((s) => ({
      client_step: s.clientStep.trim(),
      office_action: s.officeAction.trim(),
      step_fee: s.stepFee.trim(),
      duration: s.duration.trim(),
      responsible_unit: s.responsibleUnit.trim(),
    })),
  }
}

/** Moves item `index` up (-1) or down (+1) in a copy of the list. */
export function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (target < 0 || target >= items.length) return items
  const copy = [...items]
  ;[copy[index], copy[target]] = [copy[target], copy[index]]
  return copy
}

// ---------------------------------------------------------------------------
// Residents and admins
// ---------------------------------------------------------------------------

export async function fetchCharterOffices(): Promise<CharterOffice[]> {
  return check(
    await client().from('offices').select(OFFICE_COLUMNS).eq('is_active', true).order('name'),
  ) as CharterOffice[]
}

export async function searchServices(query: string, officeId: number | null): Promise<ServiceSummary[]> {
  return check(
    await client().rpc('search_services', { p_query: query.trim() || null, p_office_id: officeId }),
  ) as ServiceSummary[]
}

interface ServiceRow extends Omit<ServiceDetail, 'requirements' | 'steps'> {
  requirements: (ServiceDetail['requirements'][number] & { position: number })[]
  steps: (ServiceDetail['steps'][number] & { position: number })[]
}

const SERVICE_COLUMNS = `id, office_id, name, description, who_may_avail, fee_amount, fee_note, processing_time,
  is_published, sort_order,
  office:offices (${OFFICE_COLUMNS}),
  requirements:service_requirements (position, requirement, where_to_secure),
  steps:service_steps (position, client_step, office_action, step_fee, duration, responsible_unit)`

function toDetail(row: ServiceRow): ServiceDetail {
  const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position
  return {
    ...row,
    requirements: [...row.requirements].sort(byPosition).map(({ requirement, where_to_secure }) => ({
      requirement,
      where_to_secure,
    })),
    steps: [...row.steps].sort(byPosition).map(({ position: _position, ...step }) => step),
  }
}

export async function fetchService(id: string): Promise<ServiceDetail | null> {
  const row = check(await client().from('office_services').select(SERVICE_COLUMNS).eq('id', id).maybeSingle()) as unknown as
    | ServiceRow
    | null
  return row ? toDetail(row) : null
}

// ---------------------------------------------------------------------------
// Admins
// ---------------------------------------------------------------------------

export async function fetchOfficeServices(officeId: number): Promise<ServiceDetail[]> {
  const rows = check(
    await client().from('office_services').select(SERVICE_COLUMNS).eq('office_id', officeId).order('sort_order').order('name'),
  ) as unknown as ServiceRow[]
  return rows.map(toDetail)
}

export async function saveService(input: ServiceInput): Promise<string> {
  return check(await client().rpc('save_office_service', saveServiceArgs(input))) as string
}

export async function deleteService(id: string): Promise<void> {
  check(await client().from('office_services').delete().eq('id', id))
}

export async function updateOfficeContact(officeId: number, hours: string, numbers: string[]): Promise<void> {
  check(
    await client()
      .from('offices')
      .update({ office_hours: hours.trim() || null, contact_numbers: numbers })
      .eq('id', officeId),
  )
}
