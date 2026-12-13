import type { SupabaseClient } from '@supabase/supabase-js'
import i18n from '../../i18n'
import type { ReportType } from '../reports/types'
import { supabase } from '../supabaseClient'
import type { DirectoryCategory, DirectoryContact } from './api'
import { DIRECTORY_CATEGORIES } from './api'

/** An office as the admin directory page shows it (inactive offices included). */
export interface AdminOffice {
  id: number
  code: string
  name: string
  hotline: string | null
  contact_info: string | null
  is_active: boolean
  handles_type: ReportType
}

export interface OfficeEdit {
  name: string
  hotline: string
  contact_info: string
  is_active: boolean
}

export interface ContactEdit {
  name: string
  category: DirectoryCategory | ''
  phone: string
  address: string
  sort_order: string
}

/** Same rule as public.valid_directory_phone (the database checks it again). */
const PHONE_PATTERN = /^[0-9(+][0-9 ()+-]*[0-9]$/

function client(): SupabaseClient {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  return supabase
}

export type OfficeProblem = 'nameLength' | 'hotlineFormat' | 'contactInfoLength'
export type ContactProblem = 'nameLength' | 'categoryRequired' | 'phoneFormat' | 'addressLength' | 'orderRange'

/** Client-side checks that mirror update_office (keys under admin.directory). */
export function validateOfficeEdit(edit: OfficeEdit): OfficeProblem | null {
  const name = edit.name.trim()
  const hotline = edit.hotline.trim()
  if (name.length < 2 || name.length > 120) return 'nameLength'
  if (hotline && (hotline.length > 40 || !PHONE_PATTERN.test(hotline))) return 'hotlineFormat'
  if (edit.contact_info.trim().length > 500) return 'contactInfoLength'
  return null
}

/** Client-side checks that mirror save_directory_contact. */
export function validateContactEdit(edit: ContactEdit): ContactProblem | null {
  const name = edit.name.trim()
  const phone = edit.phone.trim()
  const order = Number(edit.sort_order)
  if (name.length < 2 || name.length > 120) return 'nameLength'
  if (!DIRECTORY_CATEGORIES.includes(edit.category as DirectoryCategory)) return 'categoryRequired'
  if (phone.length < 3 || phone.length > 40 || !PHONE_PATTERN.test(phone)) return 'phoneFormat'
  const address = edit.address.trim()
  if (address.length === 1 || address.length > 300) return 'addressLength'
  if (edit.sort_order.trim() === '' || !Number.isInteger(order) || order < 0 || order > 999) return 'orderRange'
  return null
}

export async function fetchAllOffices(): Promise<AdminOffice[]> {
  const { data, error } = await client()
    .from('offices')
    .select('id, code, name, hotline, contact_info, is_active, handles_type')
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as AdminOffice[]
}

export async function updateOffice(id: number, edit: OfficeEdit): Promise<void> {
  const { error } = await client().rpc('update_office', {
    p_office_id: id,
    p_name: edit.name,
    p_hotline: edit.hotline,
    p_contact_info: edit.contact_info,
    p_is_active: edit.is_active,
  })
  if (error) throw new Error(error.message)
}

export async function fetchAllContacts(): Promise<DirectoryContact[]> {
  const { data, error } = await client()
    .from('directory_contacts')
    .select('id, name, category, phone, address, is_active, sort_order')
    .order('sort_order')
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as DirectoryContact[]
}

/** Adds a contact (id null) or saves an existing one; returns its id. */
export async function saveDirectoryContact(id: string | null, edit: ContactEdit): Promise<string> {
  const { data, error } = await client().rpc('save_directory_contact', {
    p_id: id,
    p_name: edit.name,
    p_category: edit.category,
    p_phone: edit.phone,
    p_address: edit.address,
    p_sort_order: Number(edit.sort_order),
  })
  if (error) throw new Error(error.message)
  return String(data)
}

export async function setDirectoryContactActive(id: string, isActive: boolean): Promise<void> {
  const { error } = await client().rpc('set_directory_contact_active', { p_id: id, p_is_active: isActive })
  if (error) throw new Error(error.message)
}
