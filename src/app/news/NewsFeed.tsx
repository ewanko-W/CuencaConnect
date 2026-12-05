import { CalendarDays, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { filterByCategory, fetchFeed } from '../../lib/civic/announcements'
import { ANNOUNCEMENT_CATEGORIES, type Announcement, type AnnouncementCategory } from '../../lib/civic/types'
import { formatDateTime } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

export type CategoryFilter = AnnouncementCategory | 'all'

/** Category chips (buttons with aria-pressed) for the news feed. */
export function CategoryChips({ value, onChange }: { value: CategoryFilter; onChange: (value: CategoryFilter) => void }) {
  const { t } = useTranslation()
  return (
    <div className="segmented-toggle" role="group" aria-label={t('resident.news.filterLabel')}>
      {(['all', ...ANNOUNCEMENT_CATEGORIES] as CategoryFilter[]).map((c) => (
        <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)}>
          {c === 'all' ? t('resident.news.all') : t(`announcementCategory.${c}`)}
        </button>
      ))}
    </div>
  )
}

/** One post in the feed: category, pin, title, a short excerpt, and dates. */
export function NewsCard({ item }: { item: Announcement }) {
  const { t } = useTranslation()
  return (
    <li>
      <Link to={`/app/news/${item.id}`} className={`card list__item--link news-card${item.is_pinned ? ' news-card--pinned' : ''}`}>
        <span className="badge-row">
          <span className={`badge badge--news-${item.category}`}>{t(`announcementCategory.${item.category}`)}</span>
          {item.is_pinned && (
            <span className="badge badge--pinned with-icon">
              <Pin size={14} aria-hidden="true" />
              {t('resident.news.pinned')}
            </span>
          )}
        </span>
        <strong className="news-card__title">{item.title}</strong>
        <span className="clamp-2 small">{item.body}</span>
        <span className="muted small">
          {item.published_at && t('resident.news.posted', { date: formatDateTime(item.published_at) })}
          {item.event_date && (
            <span className="with-icon news-card__event">
              <CalendarDays size={14} aria-hidden="true" />
              {t('resident.news.eventOn', { date: formatDateTime(item.event_date) })}
            </span>
          )}
        </span>
      </Link>
    </li>
  )
}

/**
 * Published announcements for all barangays and the resident's barangay
 * (RLS decides), pinned first, with a category filter.
 */
export function NewsFeed({
  category,
  onCategoryChange,
  limit,
}: {
  category: CategoryFilter
  onCategoryChange: (value: CategoryFilter) => void
  limit?: number
}) {
  const { t } = useTranslation()
  const { data, error, loading, reload } = useAsyncData(fetchFeed, [])
  const items = filterByCategory(data ?? [], category)
  const shown = limit ? items.slice(0, limit) : items

  return (
    <div className="stack">
      <CategoryChips value={category} onChange={onCategoryChange} />
      {loading && !data && <p role="status">{t('resident.news.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {data && shown.length === 0 && (
        <p className="muted">{category === 'all' ? t('resident.news.none') : t('resident.news.noneInCategory')}</p>
      )}
      {shown.length > 0 && (
        <ul className="list" aria-label={t('resident.news.listLabel')}>
          {shown.map((item) => (
            <NewsCard key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}
