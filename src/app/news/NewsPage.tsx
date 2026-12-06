import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { ANNOUNCEMENT_CATEGORIES } from '../../lib/civic/types'
import { NewsFeed, type CategoryFilter } from './NewsFeed'

/** All published announcements for the resident, with a category filter kept in the URL. */
export function NewsPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const raw = params.get('category')
  const category: CategoryFilter = (ANNOUNCEMENT_CATEGORIES as readonly string[]).includes(raw ?? '')
    ? (raw as CategoryFilter)
    : 'all'

  return (
    <section className="stack">
      <h1>{t('resident.news.title')}</h1>
      <p className="muted small">{t('resident.news.intro')}</p>
      <NewsFeed
        category={category}
        onCategoryChange={(value) => setParams(value === 'all' ? {} : { category: value }, { replace: true })}
      />
    </section>
  )
}
