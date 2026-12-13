# Security Review

**Scope.** The resident PWA, the admin Command Center, the Supabase database (RLS, functions, triggers), Storage, the PWA and service worker, and the deployment configuration.

**Method.** Code and configuration review, automated database tests (`supabase/tests/010_security.test.sql` and the per-feature pgTAP files), front-end tests, and browser checks in Chromium: installability, Content Security Policy, and an offline cold start.

## 1. Summary of checks

| Area | Check | Result | Evidence |
|---|---|---|---|
| Access control | RLS enabled on every `public` table | Pass | `010_security`: RLS and a policy on every table |
| | Anonymous visitors can read only the barangay list | Pass | `010_security`: anon grants |
| | No RPC callable without signing in | Pass | `010_security`: anon execute |
| | Role, office and verification status cannot be changed through the API | Pass | `001_profiles_roles` |
| | Admins see all reports; critical reports are never hidden | Pass | `003`, `005`, `009` |
| | Office staff see only reports routed to their office; a removed office loses access to the report and its media; other offices' remarks stay hidden | Pass | `005_routing_status`, `014_report_routes` |
| Functions | Every `SECURITY DEFINER` function pins `search_path` | Pass | `010_security` |
| | Views run with the caller's rights (`security_invoker`) | Pass | `010_security` |
| | Internal helpers (`triage_text`, `write_audit`) not callable by clients | Pass | `010_security` |
| Audit | Admin actions are logged; the log cannot be changed or deleted | Pass | `007_audit_log` |
| Secrets | No keys, tokens or `.env` files in the repository or its history | Pass | `npm run check:secrets`; history scan |
| | Only the public anon key is used by the browser | Pass | `src/lib/supabaseClient.ts` |
| Input validation | Database constraints on every user-supplied field (length, range, enum, no control characters) | Pass | `002`, `004`, `006`, `010` |
| | Client-side checks mirror the database (UX only) | Pass | Vitest: validation tests |
| | Reports limited to the municipality (bounding box) | Pass | `002_reports` |
| Abuse limits | At most 10 reports per resident per hour; one vote per user per report | Pass | `010_security`, `003_report_votes` |
| File uploads | Private bucket; JPEG, PNG or WebP only; 5 MB per file | Pass | `010_security`: bucket limits |
| | Uploads only to the uploader's own folder, for their own open report; at most 3 per report | Pass | `010_security`: upload rules |
| | Uploaded files cannot be overwritten or deleted through the API | Pass | `010_security` |
| | Photos re-encoded on the device, removing EXIF GPS data | Pass | `src/lib/reports/image.ts` |
| Location privacy | The barangay map takes no device location; it never returns the reporter, the description, or media; sensitive reports show only the barangay reference point and the date; fewer than 3 sensitive reports in a barangay become a count | Pass | `019_nearby_reports` |
| Web Push | Recipients and the delivery log are service-role only; the Edge Function checks a shared secret from Vault; the VAPID private key is never in the app or Git | Pass | `018_push_recipients`, `src/test/pushPayload.test.ts` |
| Report status notifications | One notification per real change of the overall status, inserted only by trigger; residents read only their own and may only mark them as read; office staff and admins read none | Pass | `027_report_notifications` |
| | Report push recipients and the report delivery log are service-role only; the recipients respect the resident's "Report Updates" choice and never include the description, remarks, reasons, or names | Pass | `027_report_notifications` |
| | Report push text is a fixed template (lock screens are visible to others): no description, remarks, return or review reasons, or names; the notification opens only a page of the app | Pass | `src/test/pushPayload.test.ts`, `src/test/pushNotification.test.ts` |
| Critical report alerts | Only admins list unseen critical reports and acknowledge them; the list returns the id, main category, barangay, and time, never the description or the reporter | Pass | `028_critical_alerts` |
| | Acknowledgements are per admin and append-only (no update, delete, or truncate); an admin cannot acknowledge for another admin; each first acknowledgement is audited; acknowledging never hides a report from the Critical panel | Pass | `028_critical_alerts` |
| | Critical push recipients and the delivery log are service-role only; recipients are active admins only (no residents, office staff, or banned admins); the request sent by the database carries only the kind and report id | Pass | `028_critical_alerts` |
| | Critical push text names only the main category and barangay; never the description, media, or reporter | Pass | Vitest: `pushPayload.test.ts` |
| Community votes | Confirm and Dispute only for reports in the voter's own or followed barangays, enforced by trigger (also for direct inserts); reports without a barangay refused; withdrawing always allowed; `user_barangay_ids` not callable by clients, so no one can look up another person's barangays; no device location used | Pass | `029_vote_barangay_rule` |
| Similar reports | `similar_reports` only for verified residents with the current notice (office staff, admins, unverified users, and old consent refused); at most 3 rows; never the description, reporter, media, or coordinates; distance rounded to 10 m; the caller's own reports excluded | Pass | `030_similar_reports` |
| | Medical and crime reports matched by barangay, not by radius, and returned without distance, status, or time, so moving the pin cannot locate them | Pass | `030_similar_reports` |
| | `possible_duplicate_reports` (with descriptions) only for admins; radius and window limited by CHECK constraints (50 to 1000 m, 1 to 72 h) and editable only by admins, audited | Pass | `030_similar_reports` |
| | The check never blocks sending: it runs in the background, is skipped offline or on error, and sending never waits for it | Pass | Vitest: `similar-reports.test.tsx` |
| Report types | Every category belongs to exactly one type; triggers refuse a category of the other type and any direct change of `reports.report_type` (only `reclassify_report` may change it); `submit_report` refuses mixed or wrong-type categories | Pass | `032_report_types` |
| | `route_report` sends a report only to offices of its type, so an office never receives a report of the other type unless an admin reclassifies it | Pass | `033_report_type_routing` |
| | `reclassify_report` is admin-only (residents, office staff, and anonymous visitors refused), needs a reason, is refused while an office is working on the report or after it is closed, and is written to the routing history and the audit log; triage stays escalate-only, so a critical report stays critical | Pass | `033_report_type_routing` |
| | Critical community issues reach the Critical panel, the banner, and the critical push like emergencies | Pass | `032_report_types` |
| | `similar_reports` and `possible_duplicate_reports` compare only reports of the same type; the "moved" notification uses a fixed template | Pass | `030_similar_reports`, `033_report_type_routing` |
| | The data migration keeps a `report.type_migrated` audit row (old and new categories) for every report whose categories changed; routes and `is_critical` are not changed | Pass | Upgrade check on the earlier demo data (67 reports: 12 changed, 12 audit rows, no route changed, no critical flag lowered) |
| Test timing log | Off by default; only admins turn it on or off (audited); while off, client calls and server triggers write nothing | Pass | `031_timing_log` |
| | `timing_events` has no column for report text, names, or coordinates; `details` holds only an error type from a fixed list; the device label is at most 40 characters; the role is set by the server | Pass | `031_timing_log` |
| | Only signed-in users log (anonymous visitors cannot call `log_timing_event` or `server_now`); admin-only and server-only events, other people's reports, and implausible times are ignored; at most 20,000 rows | Pass | `031_timing_log` |
| | Only admins read the log; nobody inserts or deletes rows directly; Clear Log is admin-only and audited; the GPS test export (coordinates) is admin-only | Pass | `031_timing_log` |
| | Logging never blocks the app: client calls never throw or wait, and the server triggers swallow their own errors; CSV exports escape text that could run as a formula | Pass | Vitest: `timing-client.test.ts`, `timing-analysis.test.ts`, `submitOrSave.test.ts` |
| Civic content | News and Citizen's Charter tables: only admins write; residents read only published rows (news limited to their barangay); drafts hidden from residents; office staff read only their own office's draft services | Pass | `021_announcements`, `022_citizens_charter` |
| | `civic-media` bucket: public read, but only admins upload, replace or delete, only in the allowed folders; JPEG, PNG or WebP up to 5 MB; images re-encoded on the device (EXIF removed) | Pass | `021_announcements` |
| | Every admin create, update and delete on news and Charter tables is written to the audit log | Pass | `021_announcements`, `022_citizens_charter` |
| Projects | Only admins write projects, photos and progress updates; residents read only published projects; office staff also read their own office's drafts, not another office's; every admin change is audited | Pass | `023_projects` |
| | One rating per resident per project (primary key; `rate_project` updates it); only ID-verified residents with the current privacy notice; only published projects whose work has started; ratings of 0 or 6 refused; no delete | Pass | `023_projects` |
| | Individual ratings and follows are readable only by their owner (not by other residents or admins); the public sees only the average and count from `project_rating_summary`; anonymous visitors cannot read projects or call the RPCs | Pass | `023_projects` |
| | Project data rules: location inside Cuenca, target date not before the start, at most 10 photos, photo paths only in `projects/` and `project-updates/` | Pass | `023_projects` |
| Polls | Secret ballot: residents read only their own vote; admins cannot select from `poll_votes`; votes are not audited; results are totals only, for residents after voting or closing; per-barangay totals for admins only, with barangays under 3 votes grouped | Pass | `024_polls` |
| | One vote per resident per poll (primary key); no update or delete; only ID-verified residents with the current notice, while open, and in the poll's barangays; an option must belong to the poll (composite foreign key) | Pass | `024_polls` |
| | Only admins write polls; 2 to 6 different options; a poll is locked after its first vote (only closing early is allowed) and cannot then be deleted; admin changes are audited; drafts and other barangays' polls are hidden | Pass | `024_polls` |
| Suggestions | Visible only to the author and admins (office staff see none); only verified residents with the current notice send them, at most 5 in 24 hours; residents cannot change or delete them; admins change only status and reply ("answered" needs a reply); admin changes audited, residents' own inserts not | Pass | `025_suggestions` |
| Participation | `my_participation()` returns only the caller's own counts; anonymous visitors are denied | Pass | `026_participation` |
| ID verification | `id_verifications` has no column resembling an ID number; RLS on; residents read only their own rows and never the image paths or the reviewer; no direct insert, update, or delete; one pending row per resident (unique index); a rejection needs a non-blank reason (CHECK and RPC); residents cannot set their own `verification_status` | Pass | `034_id_verification` |
| | `submit_verification`: residents with the current notice only; an active ID type; the photos must exist in the caller's own folder and not have been used before; sets pending and is audited. `review_verification`: admins only, no self-review, a decided request cannot be reviewed again; audited; one notification for the resident | Pass | `034_id_verification` |
| | Bucket `id-documents`: private, JPEG/PNG/WebP, 5 MB; uploads only into the caller's own folder, with the current notice, while no request is pending or approved, at most 10 files; no read, update, or delete policy for anyone (admins included) | Pass | `034_id_verification` |
| | Images viewed only through `id-image-url`: `id_image_view` refuses non-admins, writes one audit row per view, and refuses purged images ("Image deleted after review"); the signed URL lasts 60 seconds and is never cached by the service worker | Pass | `034_id_verification`, `src/test/idImage.test.ts`, `src/admin/verifications/verifications-admin.test.tsx` |
| | Purge: decisions older than 7 days and unsubmitted uploads older than 24 hours are due; files are deleted through the Storage API; the row is kept with null paths and `images_purged_at`; pending requests and recent decisions are not touched; service role only | Pass | `034_id_verification` |
| | Verification notifications: own rows only (admins and office staff read none); only `read_at` can be set, once; push text never contains the reason | Pass | `034_id_verification`, `src/test/pushPayload.test.ts` |
| Office directory | Office name, hotline, contact information, and active status change only through the admin-only `update_office` (residents and office staff refused; direct updates refused by column grants); `code` and `handles_type` cannot be changed through the API; values are trimmed and validated; every edit is audited once with old and new values | Pass | `035_directory_admin` |
| | An office with open reports cannot be deactivated, so no routed report is left with an inactive office | Pass | `035_directory_admin` |
| | Other directory contacts are a separate table (never offices, so never routed to); signed-in users read only active rows; writes only through admin RPCs, audited | Pass | `035_directory_admin` |
| Reporter privacy | Only admins learn who sent a report: `reports.reporter_id` and `report_media.uploaded_by` are not selectable by any client (column grants); the name comes only from the admin-only `admin_report_reporter()` | Pass | `036_reporter_privacy` |
| | `nearby_reports`, `similar_reports`, `office_reports`, `office_status_counts`, and `my_route_detail` return no reporter id, name, or phone (checked by result column and by row content); office staff cannot read profiles; no phone number is stored | Pass | `036_reporter_privacy`, Vitest: `src/lib/office/api.test.ts`, `office-pages.test.tsx` |
| | Evidence is stored as `{client_uuid}/file`, so storage paths and signed URLs carry no user id; uploads with the older `{user_id}/...` path are refused | Pass | `036_reporter_privacy`, `010_security`, `013_report_videos`, Vitest: `uploadPaths.test.ts` |
| | Residual: evidence uploaded before this change keeps the older `{user_id}/{client_uuid}/file` path; those rows and files are hidden from office staff and visible only to admins and the reporter (test data only) | Noted | `036_reporter_privacy` |
| Weather | Open-Meteo is called from the browser with no key, credentials, or referrer, always for the Cuenca town centre; the device location is never used; the cache holds only the forecast; the travel notice is informational and creates no alert; CSP `connect-src` allows only `https://api.open-meteo.com` for it | Pass | `src/lib/weather/weather.test.ts`, `src/app/WeatherCard.test.tsx` |
| Consent | Privacy notice v3 must be accepted (server time, audited) before reporting, voting, or viewing the map | Pass | `020_consent_v3` |
| Auth | Password of at least 8 characters with letters and digits; re-authentication to change a password | Pass (local config) | `supabase/config.jsonc`; must also be set on the hosted project (README §2.A.4) |
| Transport and headers | HTTPS; HSTS; CSP; `X-Frame-Options: DENY`; `nosniff`; Permissions-Policy limiting GPS and camera to the site | Pass | `netlify.toml`; Chromium check showed no CSP violations |
| PWA | Installable (valid manifest, icons, service worker) | Pass | Chromium installability check: no errors |
| | Clear offline message; the app opens offline; reports are saved offline | Pass | Offline cold start in Chromium; Vitest offline tests |
| | Private API data not stored by the service worker | Pass | `src/sw/service-worker.ts` caches only the app shell and map tiles |

## 2. Findings fixed during this review

1. **Unbounded report submission (spam).** Fixed: `submit_report` now accepts at most 10 reports per resident per rolling hour. Offline retries of an already-sent report still succeed.
2. **Storage misuse.** A verified user could upload any number of files to their own folder. Fixed: uploads must target the uploader's own report that is still `submitted`, with at most 3 files per report.
3. **Password policy mismatch.** Supabase Auth accepted 6 characters while the app asked for 8. Fixed: 8 characters with letters and digits, in both places.
4. **Control characters in text fields.** These could corrupt the display or audit records. Fixed with check constraints.
5. **Unsupported photo formats** (for example, HEIC that a browser could not convert) failed only at upload time. Fixed: photos are validated when chosen, with a clear message.
6. **Offline start blocked by the profile request.** The installed app showed "Loading…" while the network timed out. Fixed: a minimal cached profile (UI fields only, cleared on sign-out) is used at once when the device is offline.
7. **Alerts page offline** showed "Loading" indefinitely. Fixed: it now shows an offline message and reloads when the connection returns.

## 3. Remaining risks and recommendations

| Risk | Recommendation |
|---|---|
| Automated sign-ups (bots) | Enable Supabase Auth CAPTCHA (hCaptcha or Turnstile) on the hosted project. Email confirmation must stay on. |
| Admin account compromise | Enable multi-factor authentication for administrator accounts (Supabase Auth MFA). |
| `style-src 'unsafe-inline'` in the CSP | Required by the map library's inline styles. Script execution remains restricted to `'self'`. |
| Audit log immutability depends on the database owner not disabling triggers | Acceptable for a prototype. In production, export the logs to separate write-once storage. |
| OpenStreetMap tile usage policy | Acceptable at prototype traffic levels. Use a commercial or self-hosted tile service for production. |
| ID review is a visual check | An administrator compares the photo with the account name; the system does not check the ID with the issuing agency (for example, the PhilSys authentication service). For production, consider agency verification and a second reviewer for disputed cases. During testing, use sample or mock IDs only. |
| A signed URL can be copied within its 60 seconds | Anyone given the link could open the image until it expires. Every view is audited, the link is short-lived, and the page does not send a referrer. Train administrators not to share links or screenshots. |
| The 7-day purge depends on pg_cron, pg_net, Vault, and the `purge-id-images` function | If any of them is missing, images stay longer than promised. `/admin/verifications` warns when decided images are more than a day overdue; check the job after deployment (README §1, Web Push, and §2.A). |
| Verification notifications are kept indefinitely | Each row holds only the event and times. For production, delete them with the same retention period as report notifications. |
| Public `civic-media` bucket | Anyone with a file's URL can view it, by design (public information). Admins must not upload photos showing faces, plate numbers or documents; the upload form warns about this. |
| Rate limit is per account | Combine with CAPTCHA and email confirmation so new accounts cannot be created freely. |
| Report update notifications on lock screens | The text never includes report details, but it shows that the person filed a report and, when it is sent to offices, which office has it (for example, the Municipal Health Office). Residents who share a phone can turn **Report Updates** off in Profile; in-app updates still appear. |
| Push delivery depends on the browser's push service | Delivery is not guaranteed (phone off, battery saver, push service outage, iPhone not installed to the Home Screen). The in-app status, live updates, and unread badge remain the source of truth; the delivery log records each attempt. |
| Notifications are kept indefinitely | Each row holds only the report, the event, office ids, and times. For production, add a retention period (for example, delete read notifications after 12 months). |
| Critical report alerts depend on the browser | Web Push may be delayed or blocked (browser closed, notifications blocked, push service outage), and browsers play the tone only after a click. The banner and the Critical panel do not depend on either; the command center should stay open on a staffed computer. |
| Admins with push turned on also receive municipality-wide alerts | The same browser subscription serves alerts and critical reports. This is acceptable: admins write those alerts. |
| Distances to non-sensitive reports | A verified resident can learn that a non-sensitive report (for example, a flood or a pothole) exists near any point in Cuenca, with its distance rounded to 10 m, by moving the pin. This reveals only incidents that are usually visible in public, never the reporter or description; results are limited to 3 per check and to the time window. Keep the radius small and rely on rate limits if abuse appears. |
| The flag records only that the warning was shown | `similar_warning_shown` does not record when a resident chose **Confirm This Report Instead**; that choice is counted as an ordinary vote. The evaluation should describe it as "reports sent after a warning", not as "duplicates prevented". |
| Voting limited to familiar barangays | Residents near a barangay boundary cannot vote on an incident across the boundary unless they follow that barangay. This is intended (the device location is never used); they can follow up to five barangays in Profile. |
| Health and Sanitation is not a sensitive category | The category covers public conditions (clogged canals, stagnant water, unsanitary stalls), not a person's health, so its reports are shown with their exact pin on the barangay map and in similar-report warnings. Under the Data Privacy Act, information about an individual's health is sensitive personal information; such reports belong in Medical Emergency, which stays sensitive. The form shows "Do not name people or describe anyone's illness." when Health and Sanitation is selected, and the map never shows descriptions. The remaining risk is a resident who still describes a person's illness; admins should reject or reclassify such reports. |
| Wrong report type chosen by a resident | A routine emergency sent as a community issue waits in the ordinary queue until an admin reclassifies it. Critical keywords still flag it at once, and the Community Issue form tells residents to use the Emergency form or call a hotline in an emergency. |
| Legacy reports with mixed types | The migration removed the categories of the other type from 2 demo reports ("Emergency wins"). The old lists are kept in the audit log (`report.type_migrated`), so an admin can review them. |
| Timing log entries from any signed-in user while it is on | Any signed-in user can add timing rows during a test, so a tester could add misleading times. Each row carries the server-set role, report events must concern the caller's own report, and the table is capped at 20,000 rows. Keep the log on only during supervised testing, then turn it off and clear it. |
| GPS test export contains coordinates | The CSV of test reports includes exact locations (admin only). Keep the file confidential, use it only for the GPS Localization Test, and delete it after the analysis. |
| Device labels are typed by testers | A label could contain a name. The field asks for labels such as "Phone A", allows 40 characters, and is shown only to admins. |
| Measurement accuracy | Corrected times are accurate to within half the round trip; "shown" means drawn on screen, and push_sent means accepted by the push service, not displayed on the phone. These limits are stated in the README. |

## 4. How to re-run the checks
```bash
npm run test:db
```
```bash
npm run test
```
```bash
npm run lint
```
```bash
npm run check:secrets
```

For the PWA, build and preview the app, then use Chrome DevTools: **Application → Manifest** (installability) and **Network → Offline**. Reload `/app` while offline: the offline banner should appear and the report form should still work.
