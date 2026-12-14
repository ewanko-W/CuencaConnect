# CuencaConnect

Capstone prototype: location-based civic engagement and emergency
reporting for the Municipality of Cuenca, Batangas. Student project,
simulated data only.

## Stack

React + TypeScript + Vite (PWA: web manifest and service worker);
Supabase (Auth, Postgres + PostGIS, Storage, Realtime, Edge Functions);
Leaflet + OpenStreetMap; lucide-react icons; react-i18next (English and
Filipino); tus-js-client (resumable video upload); Vitest; pgTAP.

## Structure

- /app/* resident area: mobile-first, installable PWA
- /admin/* administrative dashboard (Command Center): desktop-first,
  usable on tablets
- /office/* office dashboard for responding offices
- Shared code in src/
- All business rules (roles, triage, verification, routing, access control)
  live in Supabase (migrations, RLS, functions) so a native app can reuse
  them later.
- supabase/migrations holds every schema change
- supabase/tests holds pgTAP tests; supabase/functions holds Edge Functions
- The approved implementation plan is in docs/implementation-plan.md

## Rules

### Roles and access
- Roles: resident, office_staff, admin. Role is stored in profiles.role.
- Admins and office staff are created manually, never by public sign-up.
- Office staff must have profiles.office_id and see only reports routed to
  their office (a route that was not removed; a returned route keeps read
  access). Other offices' remarks and return reasons are never visible.
- The office dashboard reads through office_status_counts() and
  office_reports(), which run as SECURITY INVOKER so RLS still applies.
  Office staff never see the reporter's name (profiles are not readable).
- Residents never read the reports table directly: they use my_reports()
  and my_report_detail(), which return office names and statuses only.
- Only administrators learn who sent a report. reports.reporter_id and
  report_media.uploaded_by are not selectable by any client (column
  grants; a new reports column needs an explicit SELECT grant); admins read
  the name through admin_report_reporter(). Evidence is stored as
  {client_uuid}/file, so paths and signed URLs carry no user id; older
  {user_id}/{client_uuid}/file rows and objects are visible only to admins
  and the reporter.
- Privacy note: both report forms (next to Send) and the resident's report
  page (under the status) show a lock-icon line, "Your name is never shown
  to other residents or to responding offices. Only the municipal
  administrator can see who sent this report."; /admin/command/:id labels
  the field "Reporter (visible to administrators only)".
- The resident map ("Reports in my barangays") uses only nearby_reports(),
  which takes no device location: accepted, open reports from the last 14
  days in the user's own and followed barangays (max 50, critical first).
  It never returns the reporter, description, or media. Sensitive reports
  (medical, crime) show only the barangay reference point and the date;
  fewer than 3 in a barangay are shown only as a count.
- Enforce access with Row Level Security, not only route guards.
- Keep business logic in the database (constraints, triggers, RPCs, RLS).

### Consent and ID verification
- Registration requires explicit consent, recorded with a version and
  timestamp.
- The current privacy notice is version 2026-12-v3
  (public.current_consent_version() and CONSENT_VERSION in the app).
  Residents who accepted an older version must accept it again
  (accept_current_consent) before reporting, voting, or viewing the map;
  the app shows the updated notice until they do.
- Residents must be ID-verified before submitting reports or voting.
  Unverified users may read alerts, the office directory, news, the
  Citizen's Charter, projects, and poll questions, and may follow
  barangays; nothing else.
- Verification flow: upload a government ID photo, status pending, an
  admin approves or rejects with a reason (submit_verification,
  review_verification RPCs; accepted_id_types and id_verifications tables).
- Store only the ID type and verification status. Never store the ID number
  (id_verifications has no such column; a pgTAP test checks it).
- accepted_id_types: signed-in users read active rows; admins have full
  CRUD (audited) at /admin/verifications/id-types. A type in use is
  deactivated, not deleted. The back photo is optional for every type.
- id_verifications: one pending row per user (partial unique index);
  rejected needs a non-blank reason (CHECK); a resident may submit again
  after a rejection. Residents read their own rows (never the paths or the
  reviewer); admins read all; nobody writes except through the RPCs.
  profiles.verification_status changes only inside these RPCs (the
  guard_profile_update trigger still refuses clients).
- ID images live in the private bucket id-documents (JPEG, PNG, WebP;
  5 MB). A resident uploads only into their own folder
  ({user_id}/file), with the current consent, and only while they have no
  pending or approved verification (can_upload_id_image). Nobody reads the
  bucket directly, not even admins.
- submit_verification(p_id_type_id, p_front_path, p_back_path): residents
  with the current consent; the files must exist in the caller's folder
  and be new; sets the profile to pending; audited. my_verification()
  returns the caller's latest request (status, type, reason, dates).
- Admins: pending_verifications() (name, barangay, ID type, time; oldest
  first; never paths), verification_detail(), pending_verification_count()
  (sidebar badge), id_image_purge_overdue() (warning on the list page).
- ID images are viewed only through the id-image-url Edge Function: it
  calls id_image_view (admins only; one audit_log row per view; "Image
  deleted after review" once purged) and returns a 60-second signed URL.
  The review page loads each side only on request and reloads it when the
  link expires.
- Purge: pg_cron runs purge_id_images() daily (18:17 UTC), which calls the
  purge-id-images Edge Function through pg_net (Vault secrets
  id_purge_function_url and alert_push_secret). The function deletes the
  files through the Storage API (id_images_due_for_purge: decided more
  than 7 days ago, and unsubmitted uploads older than 24 hours), then
  mark_id_images_purged nulls the paths and sets images_purged_at. The row
  (type, status, dates, reviewer) is kept.
- Decisions: review_verification adds a verification_notifications row
  (approved or rejected; own rows only, read_at set once). The resident
  app refreshes the profile live (Realtime) and marks Home "New" until
  /app/verify is opened. A push ("ID Verification", /app/verify, never
  the reason) goes through send-report-push (kind "verification") to all
  the resident's subscriptions; the Report Updates switch does not apply.
- The gate, Home, Profile, and the project rating hint link to /app/verify.

### Reports, routing, and triage
- Two report types (SMILE SAFE model; reports.report_type, not null):
  emergency (fire, flood, medical, accident, crime, other_emergency;
  offices MDRRMO, BFP, PNP) and community_issue (road, utilities, waste,
  health_sanitation, other_issue; offices MHO, MEO, MENRO). Each category
  has exactly one type (categories.report_type) and each office one
  offices.handles_type; triggers refuse a category of the other type and
  any direct change of report_type. health_sanitation is not sensitive
  (the form hints not to name people or illnesses). submit_report takes
  p_report_type. Residents choose a Home card: /app/report/emergency
  (hotline section) or /app/report/issue (note pointing to emergencies);
  /app/report redirects to Home; the Report tab opens the Emergency form.
- Only admins change a report's type, with reclassify_report (reason
  required, categories of the new type, open report, no active route:
  return or remove the offices first). It writes report_route_history
  (event reclassified, from/to = types), audit_log, the timeline, and a
  moved_emergency or moved_community_issue notification. Triage reruns
  and stays escalate-only, so a critical report stays critical. A
  critical community issue is alerted like an emergency; the admin page
  shows "Reclassify as Emergency" first and the resident page advises
  calling a hotline.
- Existing data was migrated with "Emergency wins": any fire, flood,
  medical, or crime category, or a critical "other", made the report an
  emergency; other categories became other_emergency or other_issue;
  categories of the other type were dropped with a report.type_migrated
  audit row; routes were not changed.
- Routing is centralized. Triage sets only suggested_office_ids (every
  active office of the report's type that handles the category) and never
  routes. Only admins route reports, at /admin/command, through
  route_report (one or more offices of the report's type), which writes
  report_route_history (append-only) and audit_log. Routing a pending
  report accepts it; review_report accepts, rejects, marks as duplicate, or
  reopens (a reason is required except to accept).
- Each office works on its own route only (set_route_status, return_report
  with a reason, add_route_remark). An admin may remove an office only while
  its route is still new, with a reason (remove_report_route).
- The overall status (reports.status) is derived by trigger from the review
  and the routes, never set by hand: all offices returned puts the report
  back in the admin queue; all remaining offices resolved resolves it.
- A report has 1 to 3 categories, stored in report_categories (the first
  is the main category). Triage uses the most severe category as its
  baseline and is escalate-only.
- Evidence: at most 3 photos (JPEG/PNG/WebP, 5 MB) and 1 video (MP4/MOV/
  WebM, 50 MB, 60 seconds) per report, in private buckets, uploaded only
  for the reporter's own open report, into the report's {client_uuid}/
  folder. Videos use resumable (TUS) upload.
- Critical reports must always be visible to all admins, whether routed or
  unrouted and regardless of votes, and of either report type.
- /admin/command has All / Emergencies / Community Issues tabs (?type=);
  the Critical panel ignores the tab. Map pins: round for emergencies,
  rounded squares for community issues, with a visible legend. The office
  picker lists only offices of the report's type. The office portal is
  unchanged.
- Keyword triage uses editable English and Filipino keyword lists
  stored in the database.
- Confirm and Dispute (report_votes, cast_vote) are allowed only for
  reports in the voter's own barangay or a followed barangay
  (user_barangay_ids, internal; check_report_vote raises "You can confirm
  or dispute only reports in your barangay or the barangays you follow.").
  A report without a barangay cannot be voted on. Withdrawing is always
  allowed; unfollowing keeps an existing vote counted but it can no longer
  be changed. The device location is never used. Seeds add follows rather
  than relaxing the rule.
- Similar report warning (never blocks sending; critical reports are never
  hidden or delayed): the New Report page calls similar_reports(lat, lng,
  categories, barangay) in the background (debounced, skipped offline or
  on error). Verified residents with the current consent only; at most 3
  active reports of the same type with a shared category within
  community_thresholds.similar_radius_m (50 to 1000, default 150) and
  similar_window_hours (1 to 72, default 24), excluding the caller's own;
  distance rounded to 10 m; never the description, reporter, media, or
  coordinates. Medical and crime matches are found by barangay, not by
  radius, and show only the category and barangay. "Confirm This Report
  Instead" (only when can_confirm) casts a confirm vote and sends nothing;
  "Send My Report Anyway" sends with reports.similar_warning_shown = true
  (submit_report p_similar_warning_shown). Admins see Possible Duplicates
  on /admin/command/:id (possible_duplicate_reports, admins only, with
  descriptions). Both settings are edited on /admin/keywords.

### Alerts
- Alerts use realtime in-app updates and Web Push, targeted by barangay.
  Users' real-time device location is never stored or tracked.
- Every signed-in user can read every active alert; the app shows the
  user's own and followed barangays first. Only admins write alerts.
- Alert text: English title and message required; Filipino optional (both
  or neither). Residents see their language, falling back to English.
- The alert form warns (does not block) when the text seems to contain
  personal data (detect_personal_data / alert_text_warnings).
- Users may follow up to 5 barangays besides their own (followed_barangays).
- Web Push: push_subscriptions (own rows; added through
  save_push_subscription). alert_push_recipients (service role only) sends
  municipality-wide alerts to every subscriber, and barangay alerts to
  verified residents of the barangay and to its followers, in their
  language. A new alert calls the send-alert-push Edge Function through
  pg_net with a shared secret from Vault; the VAPID private key lives only
  in Edge Function secrets.

### Critical report alerts for admins
- Administrators are alerted at once when a report is critical, on every
  /admin page, without changing the Critical panel (it still lists every
  open critical report, whatever the votes, routing, or acknowledgements).
- critical_report_acks (report, admin, seen_at): append-only; admins
  insert only their own rows (acknowledge_critical_report, audited once)
  and read all rows. unseen_critical_reports() (admins only) returns the
  open critical reports the caller has not seen: id, main category,
  barangay, and time; never the description or the reporter.
- The admin area (AdminLayout, CriticalAlertsProvider) reloads it on
  Realtime report changes, on returning to the tab, and when back online.
  A banner (role="alert") on every admin page shows the count, category,
  barangay, and time with Open Report and Mark as Seen; opening
  /admin/command/:id counts as seen. The tab title becomes
  "(2) Critical Report - CuencaConnect". A Web Audio tone repeats while
  reports are unseen, only after Enable Sound or another click (browsers
  block audio before a gesture); Mute Sound is remembered in localStorage
  (cc.criticalSound). The banner works without sound.
- Web Push: a report inserted as critical, or whose is_critical turns from
  false to true (re-triage), calls send-report-push through pg_net
  ({"kind": "critical_report", "report_id"}; same Vault secrets; a notice
  when not configured). critical_push_recipients (service role only)
  returns the subscriptions of active admins only (not banned or deleted
  in Auth); critical_push_deliveries and record_critical_push_delivery
  log attempts. Admins turn push on with Turn On Notifications in the
  admin header (save_push_subscription).
- Push text: "Critical Report: Fire, Barangay Dita" (main category and
  barangay only, from reportPushText.json in the admin's language),
  urgency high, TTL one hour, requireInteraction, URL /admin/command/:id,
  one tag per report (critical-<id>).

### Report status notifications
- report_notifications: one row for the reporter per real change of the
  overall reports.status or of the review outcome (accepted, routed,
  acknowledged, in_progress, resolved, rejected, duplicate, reopened,
  moved_emergency, moved_community_issue).
  Only the deferred trigger reports_notify_status inserts, at commit
  (report_notify_state holds the last notified state): nothing when the
  status is unchanged, nothing for route-only changes, and "routed" lists
  the offices working on the report (office_ids). "acknowledged" is an
  in_progress report whose offices have only acknowledged it.
- Residents read only their own rows and may only set read_at
  (mark_report_notifications_read; never cleared). Nobody else reads
  them, not even admins. The table is in supabase_realtime: the app
  subscribes to the user's own rows to refresh My Reports and the report
  page live and to show the unread count on the My Reports tab; opening a
  report marks it read. In-app updates work without Web Push.
- profiles.notify_report_updates (default true; the Profile "Report
  Updates" switch) controls only Web Push. Alerts and report updates use
  the same push subscription.
- report_push_recipients (service role only) returns the reporter's
  subscriptions and language when notify_report_updates is true;
  report_push_deliveries and record_report_push_delivery (service role
  only) log attempts and remove gone subscriptions
  (apply_push_delivery_result, shared with alerts).
- A new row calls the send-report-push Edge Function through pg_net
  ({"kind": "status_update", "notification_id"}), with the Vault secrets
  report_push_function_url and alert_push_secret; a notice, not an error,
  when they or pg_net are missing. New kinds go in the function's switch.
- Push text: fixed English and Filipino templates
  (supabase/functions/_shared/reportPushText.json) in the recipient's
  language, never the description, remarks, return or review reasons, or
  any name except office names; rejected and duplicate only say "reviewed".
  URL /app/reports/:id; one tag per report (report-<id>), so a newer
  update replaces the older notification.

### Civic engagement (Batch 7; plan in docs/batch-7-plan.md)
- News (announcements): admins write; signed-in users read published
  posts for all barangays (empty target_barangay_ids) or their own
  barangay; office staff read every published post. Only published posts
  may be pinned; archiving unpins.
- Citizen's Charter: office_services, service_requirements, service_steps;
  offices.office_hours and contact_numbers. Published services of active
  offices are public to signed-in users; office staff also read their own
  office's drafts. Admins save a service with its lists in one step
  (save_office_service). Fees are shown for information only; no payments.
- The responsible party of a service step is a position or unit, never a
  person's name.
- Office directory (/app/directory, edited at /admin/directory): offices is
  the single source for responding offices. Admins change name, hotline,
  contact_info, and is_active only through update_office (trimmed,
  validated, updated_at set, audited as offices.edited with old and new
  values; the generic offices.update row is suppressed for it). Clients
  have UPDATE only on office_hours, contact_numbers, and
  handles_categories. offices.code and handles_type are never changed from
  the app (routing and report types depend on them). Deactivating an office
  with open routes (not removed; new, acknowledged, or in_progress; report
  still open) is refused: "This office still has open reports. Resolve,
  return, or remove them first."
- Other directory entries (municipal hall, barangay halls, hospitals,
  utilities) live in directory_contacts (name, category, phone, address,
  is_active, sort_order), never in offices, so they never appear in the
  office picker or routing. Signed-in users read active rows; admins read
  all and write only through save_directory_contact,
  set_directory_contact_active, and delete_directory_contact (audited).
- Resident Hotlines page (DirectoryPage) and the Call a Hotline section
  (EmergencyHotlines) list only the official Cuenca, Batangas emergency
  contacts in src/lib/directory/emergencyContacts.ts, from the municipal
  poster: BFP (043) 740 6367 / 0998 396 0089, PNP (043) 342 1887 /
  +63 915 954 7571, MDRRMO +63 917 834 2607, Medicare (Martin Marasigan
  District Hospital) (043) 740 1381. DirectoryPage ("Emergency
  Hotlines", also the top-bar label) shows only these four (no offices or
  other contacts), each in its poster colour with a generic lucide icon
  (no office logos: no permission), every number a tel: link (telHref)
  with a Copy button (hidden without the Clipboard API), then a 911
  backup line, "When You Call, Tell Them" (3 steps), the source, and
  EMERGENCY_CONTACTS_VERIFIED_ON ("Numbers last verified"; update it when
  rechecked). EmergencyHotlines keeps 911 first. The offices table and
  directory_contacts are unchanged (routing and /admin/directory).
- civic-media is a public-read bucket that only admins write to
  (announcements/, projects/, project-updates/). Photos must not show
  faces or personal data; the forms warn about this.
- Projects (Project Transparency Board): admins write projects,
  project_photos (max 10), and project_updates (the latest update sets
  percent_complete); residents read published projects through
  project_list; office staff also read their own office's drafts.
  Projects have no comments. One 1-5 rating per resident per project
  (rate_project; changeable, not removable), only for ID-verified
  residents with the current consent and only once work has started.
  Individual ratings and follows are readable only by their owner, not
  by admins; others see only project_rating_summary. Any signed-in user
  may follow a project.
- Polls are a secret ballot: polls, poll_options (2 to 6), poll_votes
  (one per resident per poll; no update or delete). Only ID-verified
  residents with the current consent vote, while the poll is open and
  for their barangay. Admins never read individual votes and votes are
  not audited; poll_results gives totals (residents: after voting or
  closing); poll_results_by_barangay is admin-only and groups barangays
  with fewer than 3 votes. A poll is locked after its first vote (only
  close_poll_now). Admins save polls with save_poll.
- Suggestions are visible only to their author and to admins (the inbox
  shows the barangay, not the name); verified residents with the current
  consent send at most 5 in 24 hours; admins change only status and
  reply ("answered" needs a reply). my_participation() returns the
  caller's own counts only.
- Admin create, update, and delete actions on civic tables are written to
  audit_log (audit_row_change on admin-only tables, audit_admin_change on
  tables residents also write to).

### Test timing log (Chapter III; testing only)
- app_settings.timing_log_enabled (single row, default false): only admins
  change it at /admin/timing (audited). While it is off nothing is written
  and the app behaves exactly the same; logging never blocks, delays, or
  breaks the app (client failures are ignored; server triggers swallow
  their own errors).
- timing_events holds times only: subject_type, subject_id, client_ref
  (the report's random client_uuid), event (fixed list), client_at
  (corrected), server_at (clock_timestamp), round_trip_ms, device_label
  (40 characters, chosen by the tester, never a name), network (wifi,
  cellular, unknown), queued_offline, user_role (set by the server), and
  details limited to {"error_type": offline|network|rule|unknown}, and
  report_type (report events; set by report_stored and the client). Never
  report text, coordinates, or names.
- log_timing_event: signed-in users only; a no-op while off; ignores
  server-only events, admin-only events (report_shown_on_dashboard,
  critical_banner_shown) from others, other people's reports, and
  implausible times; at most 20,000 rows. server_now() gives the server
  clock. Admins read all rows; nobody else reads; rows are removed only by
  clear_timing_log() (admins, audited). timing_gps_reports() (admins) lists
  test reports with coordinates and accuracy.
- Server events while on: report_stored (report insert), alert_created
  (alert insert), push_sent (first 'sent' row per alert or critical report
  in the push delivery logs; the Edge Functions are unchanged).
- Client (src/lib/timing): clock offset by the midpoint method, best of
  three samples, once per session and after reconnecting; unsent events
  wait in localStorage (cc.timing.pending, max 200). Events:
  report_send_tapped, report_sent, report_send_failed (with queued_offline;
  outbox retries log only the final delivery), and, once per device and
  only after a Realtime update, report_shown_on_dashboard,
  critical_banner_shown, alert_shown_in_app, status_update_shown.
- Test Settings (device label cc.timing.device, network cc.timing.network)
  appear only while the log is on: Profile for residents, /admin/timing
  for admins. /admin/timing filters by report type (old rows: "Not
  Recorded"); the CSV files have a report_type column. Statistics use the
  sample SD (n - 1) and exclude queued
  reports. CSV files are UTF-8 with BOM and guard against formula
  injection.

### Security, privacy, and UI
- Never commit secrets. Use .env.local and keep .env.example updated.
- Mobile-first UI. Geolocation needs HTTPS.
- Brand: the logo is public/logo.svg (full colour, for light backgrounds)
  and the BrandLogo component (aria-hidden, always next to the text
  "CuencaConnect"). The dark green bars (resident top bar, admin and
  office sidebars) use tone="light" (white, Sage, Cream; no disc). The
  sign-in and register pages show AuthBrand above the card (72 px logo,
  name, and auth.place) on a soft Cream band. The favicon and app icons
  are the light logo on Pine #344E41. Colours come from the palette tokens in src/index.css
  (:root: Cream #DAD7CD, Sage #A3B18A, Fern #588157, Hunter #3A5A40, Pine
  #344E41; primary = Hunter). Status colours (critical red, warning amber,
  success green) stay as they are. Text keeps WCAG AA contrast.
- No emojis in the UI. Use lucide-react icons, each with a visible text
  label or an aria-label (decorative icons are aria-hidden).
- The active tab or page is always highlighted in every navigation bar
  (NavLink active state and aria-current="page").
- Text wraps inside its container at 360 px, 768 px, and 1280 px widths.
- Data Privacy Act: collect only what is needed. No real personal data
  in seed data.
- Resident Home order: the weather card (with the greeting), then the two
  report cards side by side (Report an Emergency, Report a Community
  Issue; two columns at every width from 300 px).
- Weather card (top of the resident Home, informational only, never
  creates alerts): a photo header with the greeting h1 ("Good Morning /
  Afternoon / Evening," by the Manila clock, then the display name;
  outside the "Weather in Cuenca" region) and the current weather, then a
  white panel with humidity, wind, chance of rain, today's high and low,
  the travel notice, and a sliding "Next 6 Days" forecast (arrow buttons
  and dots only when the days do not fit; reduced motion respected).
  Open-Meteo (forecast_days=7), no key, always for the Cuenca town
  centre (the device location is never used), cached 30 minutes in
  localStorage (cc.weather.v2). Credit "Weather data by Open-Meteo.com"
  and a PAGASA link. Photo: public/images/weather-cuenca.webp (no
  metadata, precached) under a Pine tint, decorative CSS only; the white
  text on it keeps AA contrast over the brightest pixel.
- Headings, navigation labels, and button labels use Title Case (APA 7)
  in English and Filipino: src/i18n/titleCase.ts; the guard test
  src/test/title-case.test.ts checks every such label. Minor words of
  three letters or fewer stay lowercase ("Reports in My Barangays");
  Filipino function words and affix roots too ("Aking mga Ulat",
  "I-save ang Rating"). Messages and sentences stay in sentence case.

### Languages
- The UI is in English and Filipino. All UI text uses translation keys in
  src/i18n/locales/en.json and fil.json; no hardcoded strings in components.
  New screens use translation keys from the start.
- The language is chosen with the EN | FIL toggle (login, register, profile),
  detected from the browser on first visit (fallback English), remembered in
  the browser and in profiles.language ('en' or 'fil').
- Every Filipino string is listed in docs/translation-review.md for group
  review (regenerate with npm run i18n:review).
- User content (reports, alert text, office and barangay names) is never
  translated.

### Testing
- Every database rule needs a pgTAP test.

## Commands

npm run dev | npm run test | npm run lint | npm run build | npm run test:db
npm run check:i18n | npm run i18n:review | npm run check:secrets

## Workflow

Plan first. Before each commit, run npm run test, npm run lint,
npm run build, and npm run test:db. Small commits with descriptive messages.
