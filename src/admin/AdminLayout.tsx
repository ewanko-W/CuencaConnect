import { useTranslation } from 'react-i18next'
import { Languages, Map as MapIcon, Megaphone, ScrollText } from 'lucide-react'
import { SidebarLayout } from '../components/SidebarLayout'

export function AdminLayout() {
  const { t } = useTranslation()
  return (
    <SidebarLayout
      title={t('admin.nav.title')}
      label={t('admin.nav.label')}
      links={[
        { to: '/admin/command', label: t('admin.nav.command'), icon: MapIcon },
        { to: '/admin/alerts', label: t('admin.nav.alerts'), icon: Megaphone },
        { to: '/admin/keywords', label: t('admin.nav.keywords'), icon: Languages },
        { to: '/admin/audit', label: t('admin.nav.audit'), icon: ScrollText },
      ]}
    />
  )
}
