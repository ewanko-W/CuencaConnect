import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

export function NotFound() {
  const { t } = useTranslation()
  return (
    <main className="content">
      <h1>{t('common.notFound.title')}</h1>
      <p>
        <Link to="/app">{t('common.notFound.link')}</Link>
      </p>
    </main>
  )
}
