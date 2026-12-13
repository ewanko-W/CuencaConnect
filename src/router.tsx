import { Navigate, type RouteObject } from 'react-router-dom'
import { AdminAlertsPage } from './admin/alerts/AdminAlertsPage'
import { AdminAnnouncementsPage } from './admin/announcements/AdminAnnouncementsPage'
import { AdminServicesPage } from './admin/services/AdminServicesPage'
import { AdminProjectEditorPage } from './admin/projects/AdminProjectEditorPage'
import { AdminProjectsPage } from './admin/projects/AdminProjectsPage'
import { AdminPollEditorPage } from './admin/polls/AdminPollEditorPage'
import { AdminPollsPage } from './admin/polls/AdminPollsPage'
import { AdminSuggestionsPage } from './admin/suggestions/AdminSuggestionsPage'
import { AuditPage } from './admin/audit/AuditPage'
import { TimingPage } from './admin/timing/TimingPage'
import { AdminDirectoryPage } from './admin/directory/AdminDirectoryPage'
import { AdminIdTypesPage } from './admin/verifications/AdminIdTypesPage'
import { AdminVerificationReviewPage } from './admin/verifications/AdminVerificationReviewPage'
import { AdminVerificationsPage } from './admin/verifications/AdminVerificationsPage'
import { AdminReportPage } from './admin/command/AdminReportPage'
import { CommandPage } from './admin/command/CommandPage'
import { KeywordsPage } from './admin/keywords/KeywordsPage'
import { AdminLayout } from './admin/AdminLayout'
import { AppHome } from './app/AppHome'
import { AppLayout } from './app/AppLayout'
import { AppProfile } from './app/AppProfile'
import { AlertsPage } from './app/alerts/AlertsPage'
import { RegisterPage } from './app/auth/RegisterPage'
import { DirectoryPage } from './app/directory/DirectoryPage'
import { NearbyMapPage } from './app/map/NearbyMapPage'
import { NewsDetailPage } from './app/news/NewsDetailPage'
import { NewsPage } from './app/news/NewsPage'
import { NewReportPage } from './app/report/NewReportPage'
import { MyReportsPage } from './app/reports/MyReportsPage'
import { ReportDetailPage } from './app/reports/ReportDetailPage'
import { ServiceDetailPage } from './app/services/ServiceDetailPage'
import { ServicesPage } from './app/services/ServicesPage'
import { ProjectDetailPage } from './app/projects/ProjectDetailPage'
import { ProjectsPage } from './app/projects/ProjectsPage'
import { PollDetailPage } from './app/polls/PollDetailPage'
import { PollsPage } from './app/polls/PollsPage'
import { SuggestionsPage } from './app/suggestions/SuggestionsPage'
import { VerifyPage } from './app/verify/VerifyPage'
import { LoginPage } from './components/auth/LoginPage'
import { NotFound } from './components/NotFound'
import { RedirectIfSignedIn } from './guards/RedirectIfSignedIn'
import { RequireRole } from './guards/RequireRole'
import { OfficeDashboardPage } from './office/OfficeDashboardPage'
import { OfficeReportPage } from './office/OfficeReportPage'
import { OfficeLayout } from './office/OfficeLayout'

/**
 * Route map. Each area is wrapped in RequireRole; the guards are a UX
 * convenience, and Row Level Security enforces access in the database.
 */
export const routes: RouteObject[] = [
  { path: '/', element: <Navigate to="/app" replace /> },

  // Public auth pages
  { path: '/app/login', element: <RedirectIfSignedIn><LoginPage area="app" /></RedirectIfSignedIn> },
  { path: '/app/register', element: <RedirectIfSignedIn><RegisterPage /></RedirectIfSignedIn> },
  { path: '/admin/login', element: <RedirectIfSignedIn><LoginPage area="admin" /></RedirectIfSignedIn> },
  { path: '/office/login', element: <RedirectIfSignedIn><LoginPage area="office" /></RedirectIfSignedIn> },

  // Resident PWA
  {
    path: '/app',
    element: <RequireRole allow={['resident']} loginPath="/app/login" />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <AppHome /> },
          // Two report types; /app/report (old links) goes to Home, where both cards are.
          { path: 'report', element: <Navigate to="/app" replace /> },
          { path: 'report/emergency', element: <NewReportPage type="emergency" /> },
          { path: 'report/issue', element: <NewReportPage type="community_issue" /> },
          { path: 'reports', element: <MyReportsPage /> },
          { path: 'reports/:id', element: <ReportDetailPage /> },
          { path: 'map', element: <NearbyMapPage /> },
          { path: 'alerts', element: <AlertsPage /> },
          { path: 'directory', element: <DirectoryPage /> },
          { path: 'news', element: <NewsPage /> },
          { path: 'news/:id', element: <NewsDetailPage /> },
          { path: 'services', element: <ServicesPage /> },
          { path: 'services/:id', element: <ServiceDetailPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/:id', element: <ProjectDetailPage /> },
          { path: 'polls', element: <PollsPage /> },
          { path: 'polls/:id', element: <PollDetailPage /> },
          { path: 'suggestions', element: <SuggestionsPage /> },
          { path: 'profile', element: <AppProfile /> },
          { path: 'verify', element: <VerifyPage /> },
        ],
      },
    ],
  },

  // Admin command center
  {
    path: '/admin',
    element: <RequireRole allow={['admin']} loginPath="/admin/login" />,
    children: [
      {
        element: <AdminLayout />,
        children: [
          { index: true, element: <Navigate to="/admin/command" replace /> },
          { path: 'command', element: <CommandPage /> },
          { path: 'command/:id', element: <AdminReportPage /> },
          { path: 'alerts', element: <AdminAlertsPage /> },
          { path: 'keywords', element: <KeywordsPage /> },
          { path: 'announcements', element: <AdminAnnouncementsPage /> },
          { path: 'services', element: <AdminServicesPage /> },
          { path: 'projects', element: <AdminProjectsPage /> },
          { path: 'projects/:id', element: <AdminProjectEditorPage /> },
          { path: 'polls', element: <AdminPollsPage /> },
          { path: 'polls/:id', element: <AdminPollEditorPage /> },
          { path: 'suggestions', element: <AdminSuggestionsPage /> },
          { path: 'directory', element: <AdminDirectoryPage /> },
          { path: 'verifications', element: <AdminVerificationsPage /> },
          { path: 'verifications/id-types', element: <AdminIdTypesPage /> },
          { path: 'verifications/:id', element: <AdminVerificationReviewPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'timing', element: <TimingPage /> },
        ],
      },
    ],
  },

  // Office inbox
  {
    path: '/office',
    element: <RequireRole allow={['office_staff']} loginPath="/office/login" />,
    children: [
      {
        element: <OfficeLayout />,
        children: [
          { index: true, element: <OfficeDashboardPage /> },
          { path: 'reports/:id', element: <OfficeReportPage /> },
        ],
      },
    ],
  },

  { path: '*', element: <NotFound /> },
]
