import { ArrowLeft, CalendarDays, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { fetchAnnouncement } from '../../lib/civic/announcements'
import { civicImageUrl } from '../../lib/civic/civicMedia'
import { formatDateTime } from '../../lib/format'
import { useAsyncData } from '../../lib/useAsyncData'

export function NewsDetailPage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const { data, error, loading, reload } = useAsyncData(() => fetchAnnouncement(id), [id])
  const imageUrl = civicImageUrl(data?.image_path ?? null)

  return (
    <section className="stack">
      <Link to="/app/news" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('resident.news.back')}
      </Link>
      {loading && !data && <p role="status">{t('resident.news.loading')}</p>}
      {error && (
        <div className="alert alert--error" role="alert">
          <p>{error}</p>
          <button type="button" className="button button--small" onClick={reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!loading && !error && !data && <p className="card">{t('resident.news.notFound')}</p>}
      {data && (
        <article className="card stack news-article">
          <p className="badge-row">
            <span className={`badge badge--news-${data.category}`}>{t(`announcementCategory.${data.category}`)}</span>
            {data.is_pinned && (
              <span className="badge badge--pinned with-icon">
                <Pin size={14} aria-hidden="true" />
                {t('resident.news.pinned')}
              </span>
            )}
          </p>
          <h1>{data.title}</h1>
          <p className="muted small">
            {data.published_at && t('resident.news.posted', { date: formatDateTime(data.published_at) })} ·{' '}
            {data.target_barangay_ids.length === 0 ? t('resident.news.forAll') : t('resident.news.forYourBarangay')}
          </p>
          {data.event_date && (
            <p className="with-icon">
              <CalendarDays size={18} aria-hidden="true" />
              <strong>{t('resident.news.eventOn', { date: formatDateTime(data.event_date) })}</strong>
            </p>
          )}
          {imageUrl && <img className="news-article__image" src={imageUrl} alt={t('resident.news.imageAlt', { title: data.title })} />}
          <p className="news-article__body">{data.body}</p>
        </article>
      )}
    </section>
  )
}
