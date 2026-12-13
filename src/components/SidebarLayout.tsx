import { useTranslation } from 'react-i18next'
import { LogOut, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth/AuthContext'
import { OfflineBanner } from '../pwa/OfflineBanner'
import { BrandLogo } from './brand/BrandLogo'

export interface SidebarLink {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
  /** A count shown after the label (e.g., pending verifications); hidden when 0. */
  badge?: { count: number; label: string }
}

export interface SidebarGroup {
  heading: string
  links: SidebarLink[]
}

function SidebarLinks({ links }: { links: SidebarLink[] }) {
  return links.map((link) => (
    <NavLink key={link.to} to={link.to} end={link.end}>
      <link.icon size={20} aria-hidden="true" />
      <span>{link.label}</span>
      {link.badge && link.badge.count > 0 && (
        <span className="sidebar-badge" aria-label={link.badge.label}>
          {link.badge.count}
        </span>
      )}
    </NavLink>
  ))
}

/**
 * Desktop-first shell with a left sidebar, used by /admin and /office.
 * Pass `links` for a flat list, or `groups` for links under headings.
 * `header` is shown at the top of every page (the admin area uses it for
 * its controls and the critical report banner).
 */
export function SidebarLayout({
  title,
  label,
  links = [],
  groups = [],
  header,
}: {
  title: string
  label: string
  links?: SidebarLink[]
  groups?: SidebarGroup[]
  header?: ReactNode
}) {
  const { t } = useTranslation()
  const { profile, signOut } = useAuth()

  return (
    <div className="layout layout--sidebar">
      <aside className="sidebar">
        <span className="brand">
          <BrandLogo size={30} tone="light" />
          {title}
        </span>
        <nav aria-label={label} className="sidebar-nav">
          <SidebarLinks links={links} />
          {groups.map((group, index) => (
            <div key={group.heading} className="sidebar-nav__group" role="group" aria-labelledby={`sidebar-group-${index}`}>
              <span id={`sidebar-group-${index}`} className="sidebar-nav__heading">
                {group.heading}
              </span>
              <SidebarLinks links={group.links} />
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="muted">{profile?.display_name}</span>
          <button type="button" className="button button--small with-icon" onClick={() => void signOut()}>
            <LogOut size={16} aria-hidden="true" />
            {t('common.signOut')}
          </button>
        </div>
      </aside>
      <main className="content">
        {header}
        <OfflineBanner context="staff" />
        <Outlet />
      </main>
    </div>
  )
}
