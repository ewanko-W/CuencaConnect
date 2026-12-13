import { useTranslation } from 'react-i18next'

/** The pin shapes of the two report types and the critical marker. */
export function MapLegend() {
  const { t } = useTranslation()
  return (
    <ul className="map-legend" aria-label={t('admin.map.legendLabel')}>
      <li>
        <span className="map-legend__pin map-legend__pin--emergency" aria-hidden="true" />
        {t('admin.map.legendEmergency')}
      </li>
      <li>
        <span className="map-legend__pin map-legend__pin--issue" aria-hidden="true" />
        {t('admin.map.legendCommunity')}
      </li>
      <li>
        <span className="map-legend__pin map-legend__pin--emergency map-legend__pin--critical" aria-hidden="true" />
        {t('admin.map.legendCritical')}
      </li>
      <li className="muted">{t('admin.map.legendBorder')}</li>
    </ul>
  )
}
