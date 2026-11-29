import { useTranslation } from 'react-i18next'
import { Inbox } from 'lucide-react'
import { SidebarLayout } from '../components/SidebarLayout'

export function OfficeLayout() {
  const { t } = useTranslation()
  return (
    <SidebarLayout
      title={t('office.nav.title')}
      label={t('office.nav.label')}
      links={[{ to: '/office', label: t('office.nav.inbox'), icon: Inbox, end: true }]}
    />
  )
}
