import { useTranslation } from 'react-i18next'
import { fetchMyParticipation } from '../lib/civic/participation'
import { useAsyncData } from '../lib/useAsyncData'

const ITEMS = [
  ['reports_sent', 'reports'],
  ['confirmations_given', 'confirmations'],
  ['polls_answered', 'polls'],
  ['suggestions_sent', 'suggestions'],
] as const

/** Home: the resident's own activity (my_participation). */
export function ParticipationCard() {
  const { t } = useTranslation()
  const counts = useAsyncData(fetchMyParticipation, [])
  return (
    <section className="card stack-tight" aria-labelledby="participation-title">
      <h2 id="participation-title">{t('resident.home.participation.title')}</h2>
      {counts.error && <p className="muted small">{counts.error}</p>}
      {counts.data && (
        <dl className="participation">
          {ITEMS.map(([field, key]) => (
            <div key={field}>
              <dt>{t(`resident.home.participation.${key}`)}</dt>
              <dd>{counts.data![field]}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="muted small">{t('resident.home.participation.note')}</p>
    </section>
  )
}
