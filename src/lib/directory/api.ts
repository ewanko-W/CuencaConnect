import i18n from '../../i18n'
import { supabase } from '../supabaseClient'
import type { ReportType } from '../reports/types'

export interface Office {
  id: number
  code: string
  name: string
  hotline: string | null
  handles_type: ReportType
  contact_info: string | null
  office_hours: string | null
}

export const DIRECTORY_CATEGORIES = ['emergency', 'government', 'barangay', 'health', 'utility', 'other'] as const
export type DirectoryCategory = (typeof DIRECTORY_CATEGORIES)[number]

/** A directory entry that is not a responding office (public.directory_contacts). */
export interface DirectoryContact {
  id: string
  name: string
  category: DirectoryCategory
  phone: string
  address: string | null
  is_active: boolean
  sort_order: number
}

export async function fetchOffices(): Promise<Office[]> {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  const { data, error } = await supabase
    .from('offices')
    .select('id, code, name, hotline, handles_type, contact_info, office_hours')
    .eq('is_active', true)
    .order('name')
  if (error) throw new Error(error.message)
  return data as Office[]
}

/** Active other contacts (RLS hides inactive rows from non-admins as well). */
export async function fetchDirectoryContacts(): Promise<DirectoryContact[]> {
  if (!supabase) throw new Error(i18n.t('common.notConfigured'))
  const { data, error } = await supabase
    .from('directory_contacts')
    .select('id, name, category, phone, address, is_active, sort_order')
    .eq('is_active', true)
    .order('sort_order')
    .order('name')
  if (error) throw new Error(error.message)
  return data as DirectoryContact[]
}

export function telHref(hotline: string): string {
  return `tel:${hotline.replace(/[^\d+]/g, '')}`
}
