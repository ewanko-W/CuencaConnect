import { useEffect, useState } from 'react'
import { isWithinCuenca, type LatLng } from '../../lib/geo/cuenca'
import { fetchSimilarReports } from '../../lib/reports/similar'
import type { ReportCategory, SimilarReport } from '../../lib/reports/types'

export const SIMILAR_CHECK_DELAY_MS = 600

/**
 * Looks for similar open reports in the background once the location and
 * at least one category are set, and again whenever they change. It never
 * blocks sending: the form does not wait for it, and it is skipped silently
 * when offline or when the request fails (drafts saved in the outbox are
 * never checked).
 */
export function useSimilarReports(
  location: LatLng | null,
  categories: ReportCategory[],
  barangayId: number | null,
): SimilarReport[] {
  const [result, setResult] = useState<{ key: string; items: SimilarReport[] }>({ key: '', items: [] })
  const ready = location !== null && isWithinCuenca(location) && categories.length > 0
  const key = ready ? JSON.stringify([location.lat, location.lng, categories, barangayId]) : ''

  useEffect(() => {
    if (!ready || !location) return
    let active = true
    const timer = setTimeout(() => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      fetchSimilarReports({ lat: location.lat, lng: location.lng, categories, barangayId })
        .then((items) => {
          if (active) setResult({ key, items })
        })
        .catch(() => {
          // A failed check never stops the resident from sending.
        })
    }, SIMILAR_CHECK_DELAY_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
    // The key captures every input that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  // Results for an older location or category list are not shown.
  return result.key === key ? result.items : []
}
