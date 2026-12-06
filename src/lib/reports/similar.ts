import { supabase } from '../supabaseClient'
import type { ReportCategory, SimilarReport } from './types'

export interface SimilarQuery {
  lat: number
  lng: number
  categories: ReportCategory[]
  barangayId: number | null
}

/**
 * Open reports that may describe the same incident (similar_reports RPC:
 * shared category, within the admin-set radius and time window, never the
 * resident's own). Returns no rows when Supabase is not configured.
 */
export async function fetchSimilarReports(query: SimilarQuery): Promise<SimilarReport[]> {
  if (!supabase) return []
  const { data, error } = await supabase.rpc('similar_reports', {
    p_lat: query.lat,
    p_lng: query.lng,
    p_categories: query.categories,
    p_barangay_id: query.barangayId,
  })
  if (error) throw new Error(error.message)
  return (data ?? []) as SimilarReport[]
}
