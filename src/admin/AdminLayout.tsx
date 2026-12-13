import { useTranslation } from 'react-i18next'
import { BookOpenText, HardHat, IdCard, Languages, Map as MapIcon, Megaphone, MessageSquareText, Newspaper, PhoneCall, ScrollText, Timer, Vote } from 'lucide-react'
import { SidebarLayout } from '../components/SidebarLayout'
import { useTimingSync } from '../lib/timing/hooks'
import { AdminHeader } from './critical/AdminHeader'
import { CriticalAlertsProvider } from './critical/CriticalAlertsProvider'
import { CriticalBanner } from './critical/CriticalBanner'
import { usePendingVerificationCount } from './verifications/usePendingVerificationCount'

/**
 * The admin area. Every page shows the header controls and, while this
 * admin has unseen critical reports, the critical report banner.
 */
export function AdminLayout() {
  const { t } = useTranslation()
  useTimingSync(true) // test timing log; does nothing while it is off
  const pendingVerifications = usePendingVerificationCount()
  return (
    <CriticalAlertsProvider>
      <SidebarLayout
        title={t('admin.nav.title')}
        label={t('admin.nav.label')}
        header={
          <>
            <AdminHeader />
            <CriticalBanner />
          </>
        }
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
              { to: '/admin/directory', label: t('admin.nav.directory'), icon: PhoneCall },
            ],
          },
          {
            heading: t('admin.nav.groupResidents'),
            links: [
              {
                to: '/admin/verifications',
                label: t('admin.nav.verifications'),
                icon: IdCard,
                badge: {
                  count: pendingVerifications,
                  label: t('admin.nav.pendingVerifications', { count: pendingVerifications }),
                },
              },
            ],
          },
          {
            heading: t('admin.nav.groupRecords'),
            links: [
              { to: '/admin/audit', label: t('admin.nav.audit'), icon: ScrollText },
              { to: '/admin/timing', label: t('admin.nav.timing'), icon: Timer },
            ],
          },
        ]}
      />
    </CriticalAlertsProvider>
  )
}
