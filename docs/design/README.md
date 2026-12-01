# CuencaConnect: Design Documentation

This folder holds the design artifacts for CuencaConnect, the capstone prototype for location-based civic engagement and emergency reporting in the Municipality of Cuenca, Batangas. Every diagram and screen was derived from the code on this branch (`src/`, `supabase/migrations/`, `supabase/functions/`). Nothing here describes a feature that the code does not implement. All sample data is simulated; no real personal data is used.

## 1. Deliverables

| Artifact | Location | Notes |
|---|---|---|
| Data Flow Diagram, Level 0 and Level 1 | [`diagrams/dfd.drawio`](diagrams/dfd.drawio) | Two pages (Level 0, Level 1). Gane-Sarson notation; 0 line crossings and 0 overlapping lines on both pages. |
| Screen-flow diagram | [`diagrams/screen-flow.drawio`](diagrams/screen-flow.drawio) | 21 screens in Resident, Admin and Office lanes, 30 labeled navigation edges. |
| Wireframes (low fidelity) | Figma, page **Wireframes** | 21 frames, grayscale, lorem ipsum body content (navigation, buttons, field labels and tabs stay readable). Each frame is tagged with its route and source file. |
| Mockups (high fidelity) | Figma, page **Mockups** | 156 frames: 21 screens x states (Default, Empty, Loading, Error, plus Gated and Offline where the code has them) x devices (Mobile 375 x 812, Desktop 1440 x 1024). |
| Component library | Figma, page **Components** | Buttons, fields, badges, banners, cards, navigation bars and map pins, with variants and component properties. |

**Figma file:** CuencaConnect - Wireframes & Mockups: <https://www.figma.com/design/tAqgHceJfX8u3gnQ4LjdIP>

**Diagram images.** PNG and SVG exports of the draw.io files could not be produced in the build environment (draw.io export requires network access that was unavailable). Only the `.drawio` sources are committed. To export them, open each file in [app.diagrams.net](https://app.diagrams.net) and choose *File > Export as > PNG/SVG*. Save the exports as `diagrams/dfd-level0.png`, `diagrams/dfd-level1.png` and `diagrams/screen-flow.png` so that the image links in Section 2 render.

## 2. Data Flow Diagram

![DFD Level 0](diagrams/dfd-level0.png)
![DFD Level 1](diagrams/dfd-level1.png)

### 2.1 Level 0 (context diagram)

A single process, **0 Manage CuencaConnect reports and alerts**, exchanges data with three external entities:

| Entity | Input flows | Output flows |
|---|---|---|
| Resident | Login credentials, report details | Report status, alert notifications |
| Administrator | Login credentials, review decisions, alert details, keyword changes | Report queue |
| Office Staff | Login credentials, status updates | Assigned reports |

### 2.2 Level 1

| No. | Process | Main data flows | Source (traceability) |
|---|---|---|---|
| 1.0 | Authenticate login | Credentials from all three entities; account record from D1 | `src/lib/auth/api.ts`, `src/lib/auth/AuthProvider.tsx` |
| 2.0 | Submit and track report | Report details from Resident; new report to 3.0; report status and office progress back to Resident | `src/lib/reports/api.ts`, `src/app/report/NewReportPage.tsx`, `src/app/reports/*` |
| 3.0 | Triage report | Keywords from D3; triaged report to D2 | `supabase/migrations/20261127000600_triage_hardening_community_thresholds.sql` (`triage_report`) |
| 4.0 | Review and route report | Pending reports from D2; review decision from Administrator; routed report to D4 | `src/lib/admin/api.ts`, `src/admin/command/reviewActions.ts`, migration `20261201000200_report_routes.sql` |
| 5.0 | Update route status | Assigned reports from D4; status update from Office Staff; updated route status to D4 | `src/lib/office/routeActions.ts`, migration `20261202000100_office_dashboard.sql` |
| 6.0 | Publish alert | Alert details from Administrator; saved alert to D5; alert notification to Resident | `src/admin/alerts/AdminAlertsPage.tsx`, `AlertsProvider`, migrations `20261203000100`, `20261203000200` |
| 7.0 | Manage keywords | Keyword changes from Administrator; updated keywords to D3 | `src/admin/keywords/KeywordsPage.tsx` |

| Store | Contents | Main tables |
|---|---|---|
| D1 User accounts | Profiles, roles, barangay, language, consent | `profiles` |
| D2 Reports | Reports, categories, priority, review status | `reports`, `report_categories` |
| D3 Keywords | English and Filipino triage keywords, community thresholds | `keywords`, `community_thresholds` |
| D4 Report routes | Office routes, statuses, history | `report_routes`, `report_route_history`, `report_status_history` |
| D5 Alerts | Alerts and their target barangays | `alerts` |

### 2.3 Simplifications in Level 1

As requested, Level 1 was kept simple (seven processes, no Level 2) so that no lines cross or overlap. The following flows exist in the code but are **not drawn**:

- Community verification votes (confirm or dispute) and the vote thresholds
- The resident map (`nearby_reports()`), the office directory and followed barangays
- Evidence media (photos and TUS video upload to private Storage buckets)
- The audit log (`audit_log`), written by routing, review and alert actions
- External services: Web Push (`send-alert-push` Edge Function), browser geolocation, OpenStreetMap tiles
- Consent re-acceptance (`accept_current_consent`)

## 3. Screen flow

![Screen flow](diagrams/screen-flow.png)

The screen-flow diagram has three lanes:

- **Resident** (`/app/*`, mobile-first): Login, Register, Consent Update, Home, New Report, My Reports, Report Detail, Nearby Map, Alerts, Directory, Profile, Not Found.
- **Admin** (`/admin/*`, desktop-first): Admin Login, Command Center, Admin Report, Admin Alerts, Keywords, Audit Log.
- **Office** (`/office/*`, desktop-first): Office Login, Office Inbox, Office Report.

## 4. Wireframes and mockups

### 4.1 Conventions

- **Frame naming:**
  - Wireframes use `WF/<Screen>/<Device>`.
  - Mockups use `<Screen>/<State>/<Device>`, for example `Home/Loading/Mobile`.
  - A state that does not exist in the code for a screen is shown as an `(N/A)` card rather than invented.
- **Layout:** 8 px grid; auto layout throughout; Mobile 375 x 812 and Desktop 1440 x 1024.
- **Tokens:** colors, radii and type follow `src/index.css` (primary blue, status and priority colors, Inter).
- **Accessibility:**
  - Text and background pairs target WCAG 2.1 AA contrast.
  - Touch targets are at least 44 px.
  - Focus states are shown on the default login field.
  - The active navigation item is highlighted (it corresponds to `aria-current="page"` in the code).
  - Icons are lucide-style, each with a text label; no emojis are used.
- **Content:** realistic, simulated sample data (`example.test` emails, sample hotline numbers labeled as such, Filipino report text where residents would write it).

### 4.2 Prototype flows

Both the Wireframes and Mockups pages contain these starting points (Figma *Present* mode):

| Flow | Start frame | Covers |
|---|---|---|
| J1 Resident onboarding | Register | Register, Home |
| J2 Report an incident and track it | Home | New Report, Report Detail, My Reports |
| J3 Community verification | Nearby Map | Map, report card, Confirm/Dispute |
| J4 Alerts, follows and notifications | Alerts | Alerts, Profile (followed barangays, push) |
| J5 Admin triage and routing | Admin Login | Command Center, Admin Report |
| J6 Admin alerts, keywords and audit | Admin Alerts | Alerts, Keywords, Audit Log |
| J7 Office handling | Office Login | Office Inbox, Office Report |

### 4.3 Screen traceability

| Screen | Route | Source | States in mockups |
|---|---|---|---|
| Resident Login | `/app/login` | `src/components/auth/LoginPage.tsx` | Default, Loading, Error |
| Register | `/app/register` | `src/app/auth/RegisterPage.tsx` | Default, Loading, Error |
| Consent Update | gate in `AppLayout` | `src/app/ConsentUpdatePage.tsx` | Default, Loading, Error |
| Home | `/app` | `src/app/AppHome.tsx` | Default, Empty, Loading, Error |
| New Report | `/app/report` | `src/app/report/NewReportPage.tsx` | Default, Loading, Error, Gated, Offline |
| My Reports | `/app/reports` | `src/app/reports/MyReportsPage.tsx` | Default, Empty, Loading, Error |
| Report Detail | `/app/reports/:id` | `src/app/reports/ReportDetailPage.tsx` | Default, Empty (not found), Loading, Error |
| Nearby Map | `/app/map` | `src/app/map/NearbyMapPage.tsx` | Default, Empty, Loading, Error, Gated |
| Alerts | `/app/alerts` | `src/app/alerts/AlertsPage.tsx` | Default, Empty, Loading, Error |
| Directory | `/app/directory` | `src/app/directory/DirectoryPage.tsx` | Default, Empty, Loading, Error |
| Profile | `/app/profile` | `src/app/AppProfile.tsx`, `src/app/profile/*` | Default, Empty, Loading, Error |
| Not Found | `*` | `src/components/NotFound.tsx` | Default |
| Admin Login | `/admin/login` | `src/components/auth/LoginPage.tsx` | Default, Loading, Error |
| Command Center | `/admin/command` | `src/admin/command/CommandPage.tsx` | Default, Empty, Loading, Error |
| Admin Report | `/admin/command/:id` | `src/admin/command/AdminReportPage.tsx`, `RoutingCards.tsx` | Default, Empty, Loading, Error |
| Admin Alerts | `/admin/alerts` | `src/admin/alerts/AdminAlertsPage.tsx` | Default, Empty, Loading, Error |
| Keywords | `/admin/keywords` | `src/admin/keywords/KeywordsPage.tsx` | Default, Empty, Loading, Error |
| Audit Log | `/admin/audit` | `src/admin/audit/AuditPage.tsx` | Default, Empty, Loading, Error |
| Office Login | `/office/login` | `src/components/auth/LoginPage.tsx` | Default, Loading, Error |
| Office Inbox | `/office` | `src/office/OfficeDashboardPage.tsx` | Default, Empty, Loading, Error |
| Office Report | `/office/reports/:id` | `src/office/OfficeReportPage.tsx` | Default, Empty (not routed), Loading, Error |

## 5. Assumptions

1. **Loading and error states.** These were drawn from the code's loading messages and error banners. Where a screen has a generic error handler, a representative message was used.
2. **Map visuals.** The map frames are simplified illustrations of the Leaflet/OpenStreetMap view (streets, pins colored by priority, barangay overlay). They are not real map tiles.
3. **Desktop variants of resident screens** reuse the mobile layout centered at a readable width, because `/app` is mobile-first and has no separate desktop layout. Likewise, the mobile variants of admin and office screens stack the desktop columns.
4. **Sample data.** Barangay names (Dita, Ibabao, Labac, San Felipe, Bungahan) and office acronyms (MDRRMO, BFP, PNP, MHO, MEO, MENRO) follow the seed data. Phone numbers are placeholders.

## 6. Gaps between the documented rules and the code

1. **ID verification flow is not implemented.**
   - `CLAUDE.md` describes ID photo upload, `submit_verification`/`review_verification` RPCs, `accepted_id_types`/`id_verifications` tables, signed-URL viewing with audit and a 7-day purge.
   - The code has only `profiles.verification_status` and `is_verified()`; there is no upload screen, admin review page, RPCs or tables.
   - The mockups therefore show only the verification *status* (Profile, Home) and the *Gated* states. No ID upload or review screen was designed.
2. **No Level 2 DFD.** This was intentional, per the request to keep Level 1 unexploded.
3. **Diagram image exports are missing.** See Section 1.
4. **Admin user management screen.** Staff accounts are created manually outside the app, as the code and `CLAUDE.md` both state, so there is no screen for it.

## 7. Open questions

1. Should the ID verification flow (Gap 1) be designed now as a proposed feature, clearly marked as not yet implemented, or wait for the code?
2. Should the Level 1 DFD carry the omitted flows in Section 2.3 in a separate, more detailed diagram for the manuscript, or is the simplified version sufficient for the defense?
3. Should the resident area get a dedicated tablet or desktop layout, or remain mobile-only?
