import { useTranslation } from 'react-i18next'
import { BookOpenText, HardHat, Languages, Map as MapIcon, Megaphone, MessageSquareText, Newspaper, ScrollText, Vote } from 'lucide-react'
import { SidebarLayout } from '../components/SidebarLayout'

export function AdminLayout() {
  const { t } = useTranslation()
  return (
    <SidebarLayout
      title={t('admin.nav.title')}
      label={t('admin.nav.label')}
      groups={[
        {
          heading: t('admin.nav.groupEmergency'),
          links: [
            { to: '/admin/command', label: t('admin.nav.command'), icon: MapIcon },
            { to: '/admin/alerts', label: t('admin.nav.alerts'), icon: Megaphone },
            { to: '/admin/keywords', label: t('admin.nav.keywords'), icon: Languages },
          ],
        },
        {
          heading: t('admin.nav.groupCivic'),
          links: [
            { to: '/admin/announcements', label: t('admin.nav.announcements'), icon: Newspaper },
            { to: '/admin/services', label: t('admin.nav.services'), icon: BookOpenText },
            { to: '/admin/projects', label: t('admin.nav.projects'), icon: HardHat },
            { to: '/admin/polls', label: t('admin.nav.polls'), icon: Vote },
            { to: '/admin/suggestions', label: t('admin.nav.suggestions'), icon: MessageSquareText },
          ],
        },
        {
          heading: t('admin.nav.groupRecords'),
          links: [{ to: '/admin/audit', label: t('admin.nav.audit'), icon: ScrollText }],
        },
      ]}
    />
  )
}
