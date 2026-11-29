import { useTranslation } from 'react-i18next'

export function OfficeHome() {
  const { t } = useTranslation()
  return (
    <section>
      <h1>{t('office.home.title')}</h1>
      <p>{t('office.home.intro')}</p>
    </section>
  )
}
