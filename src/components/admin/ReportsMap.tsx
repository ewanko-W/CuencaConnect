import { useTranslation } from 'react-i18next'
import { useEffect } from 'react'
import { Marker, Tooltip, useMap } from 'react-leaflet'
import type { AdminReport } from '../../lib/admin/types'
import { CUENCA_CENTER } from '../../lib/geo/cuenca'
import { BaseMap } from '../map/BaseMap'
import { pinIcon } from '../map/pinIcon'
import { categoryNames } from '../icons/categoryNames'

/** Zooms to show every pin whenever the set of reports changes. */
function FitToReports({ reports }: { reports: AdminReport[] }) {
  const map = useMap()
  const key = reports.map((r) => r.id).join(',')
  useEffect(() => {
    if (reports.length === 0) return
    map.fitBounds(
      reports.map((r) => [r.lat, r.lng] as [number, number]),
      { padding: [48, 48], maxZoom: 17 },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key])
  return null
}

/**
 * All filtered reports at their exact location, coloured by priority:
 * round pins for emergencies, square pins for community issues.
 */
export function ReportsMap({
  reports,
  selectedId,
  onSelect,
}: {
  reports: AdminReport[]
  selectedId?: string | null
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation()
  return (
    <BaseMap center={CUENCA_CENTER} zoom={14} label={t('admin.map.label')} className="map map--admin">
      <FitToReports reports={reports} />
      {reports.map((r) => (
        <Marker
          key={r.id}
          position={[r.lat, r.lng]}
          icon={pinIcon(r.categories[0] ?? 'other_issue', r.severity ?? 'default', r.report_type)}
          zIndexOffset={(r.is_critical ? 1000 : 0) + (r.id === selectedId ? 2000 : 0)}
          eventHandlers={{ click: () => onSelect(r.id) }}
          title={`${categoryNames(r.categories, t)}: ${t(`status.${r.status}`)}`}
        >
          <Tooltip direction="top" offset={[0, -40]}>
            {categoryNames(r.categories, t)} · {t(`status.${r.status}`)}
            {r.barangay ? ` · ${r.barangay.name}` : ''}
          </Tooltip>
        </Marker>
      ))}
    </BaseMap>
  )
}
