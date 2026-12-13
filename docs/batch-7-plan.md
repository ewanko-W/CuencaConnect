# CuencaConnect, Batch 7: Civic engagement (news, projects, Citizen's Charter, polls, suggestions)

## Context
Batches 1–6 are complete (latest commit `0ddf4aa`, branch `claude/inspiring-dijkstra-nteuo5`). The group now wants to strengthen the civic-engagement side of the app, drawing on Naga City's MyNaga app, while staying within the approved scope:
- incident reporting;
- emergency alerts;
- crowdsourced verification;
- transparency information;
- service directories.

Payments and medical records stay out of scope.

**Decisions already made**
- Every signed-in resident, verified or not, can read news, projects, the Citizen's Charter and poll questions. The `CLAUDE.md` rule changes accordingly.
- Answering polls, rating projects and sending suggestions need ID verification and the current privacy notice.
- Polls work as a secret ballot: administrators see only totals, overall and per barangay.
- Projects have no comments. A resident can give a project one 1–5 rating, without text, so there is nothing to moderate.
- The work comes in three batches (7a, 7b, 7c), and I pause after each one for your manual test.

---

## 1. The current system

**Tables** (19 migrations, all applied; none will be edited):

| Area | Tables |
|---|---|
| People | `profiles` (role, office, barangay, verification status, consent version, language), `barangays` (boundary, reference point), `offices` (code, name, hotline, contact information, categories handled) |
| Reports | `reports` (status derived by trigger), `report_categories`, `report_media`, `report_votes`, `report_status_history` |
| Routing | `report_routes`, `report_route_history` (append-only) |
| Triage | `keywords`, `categories`, `community_thresholds` |
| Alerts | `alerts` (English and Filipino), `followed_barangays`, `push_subscriptions`, `alert_push_deliveries` |
| Audit | `audit_log` (append-only, with the view `audit_log_entries`) |

**Remote procedure calls (RPCs), the database functions the app calls:**

| Area | Functions |
|---|---|
| Residents | `submit_report`, `my_reports`, `my_report_detail`, `nearby_reports`, `cast_vote`, `withdraw_vote`, `accept_current_consent`, `save_push_subscription`, `delete_push_subscription` |
| Admin | `route_report`, `remove_report_route`, `review_report`, `admin_report_routes`, `preview_triage`, `alert_text_warnings` |
| Offices | `office_reports`, `office_status_counts`, `my_route_detail`, `set_route_status`, `return_report`, `add_route_remark` |
| Shared helpers | `is_admin`, `is_office_staff`, `is_verified`, `has_current_consent`, `my_office_id`, `my_alert_barangay_ids`, `is_within_cuenca`, `write_audit`, `audit_row_change` (a trigger that already logs alerts, offices, barangays and keywords) |

**Storage buckets:** `report-media` (photos) and `report-videos`. Both are private.

**Pages:**

| Area | Pages |
|---|---|
| Resident `/app` | Home, Report, My reports and report detail, Map, Alerts, Directory, Profile (with the privacy-notice update screen) |
| Admin `/admin` | Command Center and report page, Alerts, Keywords, Audit |
| Office `/office` | Dashboard and report page |

**Shared code to reuse:**
- `SidebarLayout`, `VerificationGate`, `useAsyncData`, `BaseMap` and `pinIcon`, `format.ts`, `serverErrors.ts`;
- the translation tests and checks;
- the deferred "at least one" check pattern from `report_categories`.

**Two gaps worth knowing about:**
- **ID verification** (done in December 2026; see `docs/implementation-plan.md`, Phase 2 as built) had no screens and no `id_verifications` table yet. Residents become verified only through seed data or SQL. This matters for polls and suggestions. I propose building it as a separate batch after Batch 7, if you want it.
- **The `README.md` deployment section** (since updated) said "Until the ID-verification screens are built". That stays accurate until the verification batch is done.

---

## 2. Rules that apply to every Batch 7 table
- **New migrations only**, named `20261205…`.
- **Row Level Security** on every table:
  - residents read only published rows and write only their own rows;
  - admins manage everything;
  - office staff read the published content, plus their own office's services and projects (including drafts).
- **Audit log**:
  - Tables only admins write to get the existing `audit_row_change` trigger.
  - Tables residents also write to (ratings, suggestions) get a new trigger, `audit_admin_change`. It logs a change only when an admin makes it, so residents' own entries stay out of the audit log.
- **Images.** A new bucket, `civic-media`:
  - **public read** (this is public information), JPEG, PNG or WebP up to 5 MB;
  - only admins may upload, replace or delete, and the database itself enforces this;
  - paths follow `announcements/…`, `projects/…` and `project-updates/…`;
  - the admin forms warn against photos showing faces or personal data.
- **Barangay targeting**: an empty list of barangays means all barangays. A shared trigger checks that every barangay id exists, following the pattern of `check_alert_targets`.
- **Text**: content entered by admins is shown as written and never translated, as with reports and alerts. All interface text uses translation keys in English and Filipino.

---

## Batch 7a: News and the Citizen's Charter

### Migration `20261205000100_civic_media_and_announcements.sql`
- The `civic-media` bucket, its storage policies, and the `audit_admin_change()` trigger function.
- New types:
  - `announcement_category`: advisory, news, event, ordinance;
  - `announcement_status`: draft, published, archived.
- New table `announcements`:

  | Column | Rule |
  |---|---|
  | `title` | 3–150 characters |
  | `body` | 1–5,000 characters |
  | `category` | `announcement_category` |
  | `image_path` | optional |
  | `event_date` | optional |
  | `target_barangay_ids` | `smallint[]`; empty means all barangays |
  | `is_pinned` | yes or no |
  | `status` | `announcement_status` |
  | `published_at`, `archived_at` | set by trigger |
  | `created_by`, `updated_by`, `created_at`, `updated_at` | set by trigger |

- **Row Level Security:**
  - Signed-in residents and office staff read published posts aimed at all barangays or at the resident's own barangay.
  - Admins can create, read, update and delete everything.
  - Every change is logged with `audit_row_change`.
- **Feed order:** pinned posts first, then the newest. This is a plain `select`, with the Row Level Security filter above applied.

### Migration `20261205000200_citizens_charter.sql`
- **`offices` gains** `office_hours` (text) and `contact_numbers` (up to 5 entries). The existing audit trigger on `offices` already covers these columns.
- **New table `office_services`:**
  - `office_id`, `name`, `description`;
  - `who_may_avail` (who can apply for the service);
  - `fee_amount` (numeric, display only) and `fee_note`;
  - `processing_time` (text), `is_published`, `sort_order`.
- **New table `service_requirements`:** `service_id`, `position`, `requirement`, `where_to_secure` (where to get it).
- **New table `service_steps`:** `service_id`, `position`, `client_step`, `office_action`, `step_fee`, `duration`, `responsible_unit`. Following the Citizen's Charter format, the responsible party is a position or unit, never a person's name.
- **RPC `search_services(p_query text, p_office_id smallint)`**, which runs with the caller's permissions (security invoker), so Row Level Security still applies:
  - case-insensitive search over the service name, description, requirements and office name;
  - returns published services only.
- **Row Level Security:**
  - Signed-in users read published services together with their requirements and steps.
  - Office staff also read their own office's unpublished services.
  - Admins can create, read, update and delete everything.
  - All changes are logged.

### Simulated data: `supabase/seed/simulated_civic.sql` and `supabase/seed/remove_simulated_civic.sql`
- All of it is fictitious and marked "(simulated)". Phone numbers use the existing `(043) 000-0000` pattern, and no real names appear.
- It runs only once: it does nothing if the data is already there.
- `supabase/config.jsonc` runs it after `simulated_reports.sql`.
- Each later batch adds to these two files.
- **Content in 7a:** 8 announcements (one pinned, one archived, some for specific barangays) and 2 or 3 services for each seeded office, with their requirements and steps.

### Resident pages
- **Home:**
  - a **News** feed: pinned posts first, the latest 5, with category chips to filter, and a "See all news" link;
  - a **Community** quick-link grid (News, Projects, Services, Polls, Suggestions). In 7a, the links for later batches are hidden until those batches add them.
- **`/app/news`:** the full feed with a category filter, and the archived posts hidden.
- **`/app/news/:id`:** the post detail, with its image, event date and target barangays.
- **`/app/services`:** the Citizen's Charter, with a search box and an office filter.
- **`/app/services/:id`:** the requirements as a checklist, the numbered steps, fees formatted as pesos (with "Free" for no fee), the processing time, and the office's hours and contact numbers.
- **Directory:** each office shows its hours and a "Services of this office" link.

### Admin pages
- **Sidebar:** the links are grouped under headings: *Emergency response* (Command, Alerts, Keywords) and *Civic engagement* (News, Services, and later Projects, Polls, Suggestions), with Audit at the end. The active page stays highlighted.
- **`/admin/announcements`:**
  - a list filtered by status;
  - an editor (create, edit, publish, pin and unpin, archive, delete drafts);
  - an image upload, with a preview and a warning about faces and personal data;
  - barangay targeting with the same picker as the alerts form;
  - the personal-data warning from the alerts form, through `detect_personal_data`.
- **`/admin/services`:**
  - an office selector;
  - a list of that office's services;
  - an editor with requirement and step lists that can be reordered;
  - fields for the office's hours and contact numbers.

### Tests
- **pgTAP `021_announcements`:**
  - drafts and archived posts are hidden from residents;
  - barangay targeting works (own barangay versus another barangay);
  - an unverified resident can read published posts;
  - residents and office staff cannot write;
  - only admins can upload to `civic-media`;
  - each admin create, update and delete writes an audit row.
- **pgTAP `022_citizens_charter`:**
  - unpublished services are hidden from residents;
  - office staff see their own office's drafts and no other office's drafts;
  - search matches requirements and office names;
  - residents cannot write;
  - changes are logged in the audit log.
- **Vitest:**
  - feed order and category filtering;
  - peso and "Free" formatting;
  - search and filter logic;
  - form validation for both editors;
  - Home shows the pinned post first and the Community links;
  - the new admin links show as active on their pages;
  - the services search page.

---

## Batch 7b: Project Transparency Board

### Migration `20261206000100_projects.sql`
- New type `project_status`: planned, ongoing, completed, delayed.
- **New table `projects`:**

  | Column | Rule |
  |---|---|
  | `name`, `description` | |
  | `office_id` | the implementing office |
  | `barangay_id` | empty means the whole municipality |
  | `location` | a geographic point, checked to be inside Cuenca with `is_within_cuenca` |
  | `budget` | 0 or more |
  | `fund_source`, `contractor` | |
  | `start_date`, `target_end_date` | the target end date cannot be before the start |
  | `status` | `project_status` |
  | `percent_complete` | 0–100 |
  | `is_published` | yes or no |
  | timestamps and authors | set by trigger |

- **New table `project_photos`:** `project_id`, `storage_path`, `caption`, `sort_order`. At most 10 photos per project, enforced by a trigger.
- **New table `project_updates`:** `project_id`, `update_date`, `note`, `percent_complete`, optional `photo_path`. When an update is the latest by date, a trigger copies its `percent_complete` to the project.
- **New table `project_follows`** (`user_id`, `project_id`, primary key on both):
  - any signed-in resident can follow a project;
  - residents read and write only their own rows.
- **New table `project_ratings`** (`project_id`, `user_id`, `rating` from 1 to 5, timestamps):
  - the primary key on (`project_id`, `user_id`) allows one rating per resident per project;
  - only verified residents with the current consent may rate, and they may change their own rating;
  - residents read only their own rows;
  - there is no comment column.
- **The view `project_list`** (security invoker, so Row Level Security applies) shows each project with:
  - latitude and longitude, the office name and the barangay name;
  - the average rating and the number of ratings, computed by the security-definer function `project_rating_summary` so that individual ratings stay private;
  - whether the current user follows the project.
- **Row Level Security:**
  - Signed-in users read published projects, with their photos and updates.
  - Office staff also read their own office's unpublished projects.
  - Admins can create, read, update and delete everything.
  - Changes are logged with `audit_row_change` on `projects`, `project_photos` and `project_updates`.

### Simulated data
Six fictitious projects (for example, "Barangay road concreting, simulated") in different statuses, with updates and simulated ratings from the residents created by `simulated_reports.sql` (`sim-01` to `sim-12`, which cannot sign in).

### Pages
- **Resident:**
  - **`/app/projects`:** List and Map tabs (Leaflet pins coloured by status), filters for status, barangay and "Following", and progress bars.
  - **`/app/projects/:id`:** the details, a budget box, photos, a timeline of progress updates, a Follow button, and a 1–5 star rating; the stars are keyboard-accessible and each has a label.
- **Admin:**
  - **`/admin/projects`:** the list of projects.
  - **`/admin/projects/:id`:** an editor with a map location picker that reuses `LocationPicker`, plus photo management and a form to add progress updates.

### Tests
- **pgTAP `023_projects`:**
  - unpublished projects are hidden from residents;
  - each resident gets one rating per project (a second insert fails with a unique violation, error `23505`);
  - unverified residents cannot rate;
  - residents cannot read other residents' ratings or follows, but the summary returns the average;
  - the latest update sets the percent complete;
  - a location outside Cuenca is rejected;
  - office staff can read but not write;
  - changes are logged in the audit log.
- **Vitest:** progress and status display, the star rating's behaviour and accessibility, the List/Map switch, filters, and validation in the admin editor.

---

## Batch 7c: Polls, Suggestion Box, and "My participation"

### Migration `20261207000100_polls.sql`
- **New table `polls`:** `question` (5–300 characters), optional `description`, `target_barangay_ids` (empty means all), `opens_at`, `closes_at` (after `opens_at`), `is_published`, and authors and timestamps.
- **New table `poll_options`:** `poll_id`, `position` from 1 to 6, `label`, unique on (`poll_id`, `id`).
- **Option rules:**
  - A trigger allows at most 6 options.
  - A deferred check requires a published poll to have at least 2 options.
  - Once a poll has votes, its question and options can no longer be changed.
- **RPC `save_poll(...)`**, for admins: saves the poll and its 2–6 options in one step and writes the audit log.
- **New table `poll_votes`:**

  | Column | Rule |
  |---|---|
  | `poll_id` | |
  | `option_id` | a composite foreign key to `poll_options (id, poll_id)` |
  | `voter_id` | defaults to the signed-in user |
  | `barangay_id` | copied from the voter's profile by a trigger, for the per-barangay totals |
  | `created_at` | |

  - **The primary key (`poll_id`, `voter_id`) is the one-vote-per-poll rule.**
  - The insert policy accepts a vote only when the voter is the signed-in user, ID-verified, with the current consent, the poll is published and open, and the voter's barangay is in the poll's scope. A trigger returns a clear message for each of these failures.
  - There is **no update or delete** policy, so a vote cannot be changed or withdrawn.
  - Residents read only their own vote.
  - **Admins cannot read individual votes** (secret ballot).
- **RPC `poll_results(poll_id)`:** the total for each option. Admins can always call it; a resident only after they have voted or once the poll has closed, and only for a poll in their scope.
- **RPC `poll_results_by_barangay(poll_id)`:** admins only; counts only, never voters.

### Migration `20261207000200_suggestions_and_participation.sql`
- New types:
  - `suggestion_category`: infrastructure, environment, health and sanitation services, peace and order, permits and business, events and tourism, app feedback, other;
  - `suggestion_status`: received, under review, answered.
- **New table `suggestions`:**

  | Column | Rule |
  |---|---|
  | `user_id` | defaults to the signed-in user |
  | `category` | `suggestion_category` |
  | `message` | 10–2,000 characters |
  | `status` | defaults to received |
  | `reply`, `replied_by`, `replied_at` | the admin's reply |
  | timestamps | |

  - A verified resident with the current consent can send at most 5 suggestions a day.
  - Residents read only their own suggestions and cannot change them.
  - Admins read all of them, but column privileges let them update only `status` and `reply`. The answered status requires a reply.
  - Admin changes are logged with `audit_admin_change`.
- **RPC `my_participation()`:** for the signed-in user, the number of reports sent, confirmations given and polls answered. It also returns the number of suggestions sent, so the card can show it.

### Simulated data
Three polls (open, closed, and limited to one barangay) with simulated votes, and suggestions in every status, some with replies.

### Pages
- **Resident:**
  - **`/app/polls`:** lists open and closed polls in the resident's scope.
  - **`/app/polls/:id`:** the resident votes once. Results (bars with percentages) appear after voting or once the poll closes. Unverified residents see the existing `VerificationGate` instead of the voting form.
  - **`/app/suggestions`:** a form with a reminder that emergencies go through 911 or Report, and a history of the resident's suggestions with their status and the admin's reply.
  - **Home:** the **My participation** card (reports sent, confirmations given, polls answered), and the Polls and Suggestions links turned on.
- **Admin:**
  - **`/admin/polls`:** a list, an editor for 2–6 options, and results overall and per barangay.
  - **`/admin/suggestions`:** an inbox filtered by status and category, with reply and status changes.

### Tests
- **pgTAP `024_polls`**, which the request emphasizes:
  - a second vote by the same voter fails with a unique violation (`23505`), and a vote cannot be updated or deleted;
  - a voter whose barangay is outside the scope, an unverified resident, a resident without the current consent, and a vote before opening or after closing are all refused;
  - an option from another poll is rejected;
  - results are hidden before voting and while the poll is open, and visible after voting or closing;
  - admins see the per-barangay totals but cannot select from `poll_votes`;
  - there are 2 to 6 options, and the poll cannot be edited after the first vote;
  - changes are logged in the audit log.
- **pgTAP `025_suggestions`:**
  - residents see and send only their own suggestions;
  - there is a daily limit;
  - residents cannot set the status or the reply;
  - admins can reply, the answered status requires a reply, and the change is logged;
  - office staff see nothing.
- **pgTAP `026_participation`:** the counts are correct and cover only the user's own activity.
- **Vitest:**
  - when results become visible;
  - the percentage calculation;
  - the poll editor's 2–6 option validation;
  - the suggestion form's validation and history;
  - the participation card on Home.

---

## Documentation (updated in each batch)
- **`README.md`:** the features table, the admin pages, and the new seed and removal files.
- **`CLAUDE.md`:**
  - unverified residents may read news, projects, the Citizen's Charter and poll questions;
  - polls are a secret ballot, one vote per poll;
  - project ratings carry no comments;
  - suggestions are visible only to their author and to admins;
  - `civic-media` is a public, admin-only bucket for photos without personal data.
- **Other docs:**
  - a new "Batch 7" section in `docs/implementation-plan.md` and `docs/batch-plan.md`;
  - new entries in `docs/security-review.md`;
  - `docs/translation-review.md`, regenerated.

## Verification after each batch
- Here:
  - `npm run test`, `npm run lint`, `npm run build`, `npm run check:i18n`, `npm run check:secrets`;
  - every pgTAP file on a freshly rebuilt scratch database;
  - Playwright screenshots of the new pages at 360, 768 and 1280 px, sent to you.
- After that, small commits pushed to `claude/inspiring-dijkstra-nteuo5`. No secrets or `service_role` key are ever printed or committed.
- On your computer: `npm run test:db` and `npm run db:reset`, then the manual steps in PowerShell.
- **Representative manual checks:**
  - **7a:** publish a pinned post for Dita; it shows on Home for `verified.resident` (Dita) and not for `neighbor` (Ibabao); search the Citizen's Charter for "clearance".
  - **7b:** rate a project, then rate it again (the rating is updated, not added again); check the project on the map.
  - **7c:** vote on a poll and vote again (refused); results show after voting; send a suggestion, reply as admin, and see the reply in the resident's history.
