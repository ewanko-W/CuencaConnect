# CuencaConnect

A capstone prototype for location-based civic engagement and emergency reporting for the Municipality of Cuenca, Batangas. **All data is simulated.**

| Area | Path | Users |
|---|---|---|
| Resident PWA (mobile-first, installable) | `/app` | Residents |
| Command Center (desktop-first, tablet-friendly) | `/admin` | Municipal administrators |
| Office dashboard (inbox and report pages) | `/office` | Responding-office staff |

**Stack.** React, TypeScript and Vite; Supabase (Auth, Postgres with PostGIS, Storage, Realtime); Leaflet with OpenStreetMap; Vitest; pgTAP.

**Documentation**
- [`docs/implementation-plan.md`](docs/implementation-plan.md): design, schema, routes, and build phases
- [`docs/triage-and-community-verification.md`](docs/triage-and-community-verification.md): how priority and community votes work
- [`docs/security-review.md`](docs/security-review.md): security checklist, findings, and remaining risks
- [`docs/provisioning-staff.md`](docs/provisioning-staff.md): creating admin and office-staff accounts
- [`CLAUDE.md`](CLAUDE.md): project rules

---

## 1. Local setup

### Requirements
- Node.js 20 or later, and npm
- Docker Desktop, running (the local Supabase stack runs in Docker)
- Optional: `psql`, the PostgreSQL client, for `npm run db:simulate`

### Steps
1. Get the code and install dependencies:
   ```bash
   git clone https://github.com/ewanko-W/CuencaConnect.git
   ```
   ```bash
   cd CuencaConnect
   ```
   ```bash
   npm install
   ```
2. Start the local Supabase stack. The first run downloads the Docker images. When it finishes it prints the **API URL** and the **anon key**.
   ```bash
   npm run db:start
   ```
3. Create the database and load the seed data (migrations, reference data, demo accounts and simulated reports):
   ```bash
   npm run db:reset
   ```
4. Create your local environment file. Copy `.env.example` to `.env.local`, then paste the API URL and anon key printed in step 2. `.env.local` is ignored by Git; never commit it.
   ```bash
   cp .env.example .env.local
   ```
5. Start the app and open <http://localhost:5173/app>. The browser allows GPS on `localhost` without HTTPS.
   ```bash
   npm run dev
   ```

### After pulling new changes
New features often add migrations. If a page shows "This feature is not available yet. The database needs the latest update" (or the technical message `Could not find the table … in the schema cache`), the database the app uses is missing them. Check `VITE_SUPABASE_URL` in `.env.local`:
- **Local** (`http://127.0.0.1:54321`): run `npm run db:reset`. It applies every migration and reloads all seed data; it also clears local test data and the Vault secrets, so repeat the Web Push step below if you use push.
  ```bash
  npm run db:reset
  ```
- **Supabase Cloud** (`https://<ref>.supabase.co`): apply the migrations **before** running any seed file, in this order. `YOUR_PROJECT_REF` is the `<ref>` part of the URL.
  ```bash
  npx supabase link --project-ref YOUR_PROJECT_REF
  ```
  ```bash
  npx supabase migration list --remote
  ```
  ```bash
  npx supabase db push --remote
  ```
  Supabase CLI 3 targets the **local** database unless you pass `--remote`; without it, `db push` only reports "Local database is up to date" and leaves Supabase Cloud unchanged. Run `npx supabase migration list --remote` again: every migration should now show both a Local and a Remote version. Only then run any new `supabase/seed/simulated_*.sql` file in the dashboard **SQL Editor** (see §2.A step 3). A seed file run too early stops with "The Batch 7 tables are missing…" or `relation … does not exist` and writes nothing; apply the migrations and run it again.

  Do not paste migration files into the SQL Editor: that skips the migration history, so the next `db push` would try to apply them again and fail.

If the message stays for more than a minute, reload the API schema by running `notify pgrst, 'reload schema';` in the SQL Editor.

### Demo accounts (local only)
All demo accounts use the password `CuencaDemo2026!`. They are created by `supabase/seed.sql` and must **never** be created on a hosted project.

| Email | Role | Area |
|---|---|---|
| `resident@example.test` | Resident, unverified (alerts and directory only) | `/app` |
| `verified.resident@example.test` | Resident, verified, Barangay Dita | `/app` |
| `neighbor@example.test` | Resident, verified, Barangay Ibabao | `/app` |
| `ana.demo@`, `jose.demo@`, `liza.demo@example.test` | Residents, verified (their votes show the community statuses) | `/app` |
| `bfp.staff@example.test` | Office staff (BFP) | `/office` |
| `admin@example.test` | Administrator | `/admin` |

### Seed data
`npm run db:reset` loads these files in order (see `supabase/config.jsonc`):

| File | Contents | Safe on the hosted demo? |
|---|---|---|
| `supabase/seed/reference_data.sql` | Offices (placeholder hotlines) and the starter English and Filipino keywords | Yes |
| `supabase/seed.sql` | Demo accounts with a known password, demo reports and alerts | **No, local only** |
| `supabase/seed/simulated_reports.sql` | 12 simulated residents who cannot sign in, plus 60 simulated reports in English, Filipino and Taglish, with statuses, timelines and votes | Yes |
| `supabase/seed/simulated_civic.sql` | Simulated civic content: 8 news posts (one pinned, one archived, two for single barangays), office hours and sample contact numbers, 13 Citizen's Charter services with their requirements and steps, 6 projects (one unpublished draft) with progress updates, 4 polls (open for all, closed, open for Dita only, and an upcoming draft), and, if the `sim-01`…`sim-12` residents exist, their project ratings, poll votes, and 8 suggestions in every status (some with replies) | Yes |

Simulated reports can also be added to, or removed from, any database. Both commands use `DATABASE_URL`, or the local database if it is unset:
```bash
npm run db:simulate
```
```bash
npm run db:simulate:remove
```

The simulated civic content works the same way. Its removal file deletes only the simulated rows (by their fixed id prefixes) and the sample office hours and numbers:
```bash
npm run db:simulate:civic
```
```bash
npm run db:simulate:civic:remove
```

### Commands
| Command | Purpose |
|---|---|
| `npm run dev` | Development server (the service worker is off in development) |
| `npm run build` | Type-check and production build (includes the service worker) |
| `npm run preview` | Serve the production build at <http://localhost:4173> |
| `npm run test` | Front-end tests (Vitest) |
| `npm run test:db` | Database tests (pgTAP), via `supabase test db` |
| `npm run lint` | Lint (oxlint) |
| `npm run check:secrets` | Fail if a tracked file looks like it contains a key or password |
| `npm run db:reset` | Recreate the local database and load all seed files |
| `npm run db:types` | Regenerate the TypeScript database types |

Before each commit, run:
```bash
npm run test && npm run lint && npm run test:db && npm run check:secrets
```

### Web Push (optional)
Alerts and report status updates always appear in the app in real time. Web Push also notifies phones and computers when the app is closed. It needs a key pair, two Edge Functions (`send-alert-push` for alerts and `send-report-push` for report status updates and critical reports for admins), and three Vault secrets. Without them, alerts and report updates are saved and shown in the app as usual.

1. Generate VAPID keys (once): `npx -y web-push generate-vapid-keys`.
2. Put the **public** key in `.env.local` as `VITE_VAPID_PUBLIC_KEY`, then restart `npm run dev`.
3. Copy `supabase/functions/.env.example` to `supabase/functions/.env` (Git ignores it) and fill in `ALERT_PUSH_SECRET` (a long random string), both VAPID keys, and `VAPID_SUBJECT` (`mailto:` and the municipality's contact address).
4. Serve the function: `npx supabase functions serve --env-file supabase/functions/.env`
5. In Supabase Studio (`http://127.0.0.1:54323`), SQL Editor, store where the database should send new alerts:
   ```sql
   select vault.create_secret('http://host.docker.internal:54321/functions/v1/send-alert-push', 'alert_push_function_url');
   select vault.create_secret('http://host.docker.internal:54321/functions/v1/send-report-push', 'report_push_function_url');
   select vault.create_secret('THE SAME VALUE AS ALERT_PUSH_SECRET', 'alert_push_secret');
   select vault.create_secret('http://host.docker.internal:54321/functions/v1/purge-id-images', 'id_purge_function_url');
   ```
   Both push functions use the same shared secret (`alert_push_secret`) and the same VAPID keys; `functions serve` in step 4 serves them and the two ID image functions (`id-image-url`, `purge-id-images`).
   `npm run db:reset` clears Vault, so repeat this step after a reset.
6. Sign in, open **Profile**, and choose **Turn On Notifications**. Push works on `http://localhost` in Chrome and Edge. Phones need the HTTPS deployment below; iPhones also need the app added to the Home Screen.

On Supabase Cloud:
1. `npx supabase secrets set --env-file supabase/functions/.env`
2. `npx supabase functions deploy send-alert-push --no-verify-jwt`, `npx supabase functions deploy send-report-push --no-verify-jwt`, and `npx supabase functions deploy purge-id-images --no-verify-jwt` (the database calls them with the shared secret, not a user's sign-in), and `npx supabase functions deploy id-image-url` (called by signed-in admins, so it keeps JWT verification)
3. In the dashboard SQL Editor, the three Vault secrets with `https://<project-ref>.supabase.co/functions/v1/send-alert-push` and `https://<project-ref>.supabase.co/functions/v1/send-report-push`. If you set up alerts before, add only `report_push_function_url`:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-report-push', 'report_push_function_url');
   ```
   For the daily deletion of ID images, also add:
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/purge-id-images', 'id_purge_function_url');
   ```
4. Set `VITE_VAPID_PUBLIC_KEY` in Netlify (or Cloudflare Pages) too.
5. The migration enables `pg_cron` and schedules the daily job `purge-id-images` (18:17 UTC, 02:17 in Manila). If `npx supabase db push --remote` prints the notice "pg_cron is not available here", enable `pg_cron` in the dashboard (**Database → Extensions**) and schedule the job once in the SQL Editor:
   ```sql
   select cron.schedule('purge-id-images', '17 18 * * *', 'select public.purge_id_images()');
   ```

To test critical report alerts: sign in as an admin on a computer and choose **Turn On Notifications** in the admin header (and **Enable Sound**). As a verified resident, send a report whose description contains a critical keyword such as "sunog". Every admin page shows the banner, plays the tone, and counts the report in the tab title; when the dashboard is closed, the computer shows "Critical Report: Fire, Barangay ...", which opens the report in the Command Center. Critical alerts use the same function, secrets, and Vault entries as report updates: after pulling this change, run `npx supabase db push` and redeploy `send-report-push`.

To test report updates: sign in as a verified resident on a phone with notifications on, send a report, then accept or route it from `/admin/command` on a computer. My Reports changes at once, and the phone shows "Report Update". Turning **Report Updates** off in Profile stops the notifications but not the in-app updates.

To test ID verification: register a new resident, open **Verify My ID** (Profile, or any "Requires a Verified Account" notice), choose an ID type, and upload a photo of a **sample or mock ID, never a real one**. The status becomes "We Are Reviewing Your ID". As an admin, open **Verifications** (the sidebar shows the number waiting), load the images (each view adds an `id_verification.image_viewed` row to the audit log, and the link expires after about a minute), and reject with a reason. The resident sees the reason at once and can **Submit Again**; approve the new request, and the resident can report and vote. To test the purge without waiting 7 days, run in the SQL Editor `update public.id_verifications set reviewed_at = now() - interval '8 days' where id = '<verification id>';` and then `select public.purge_id_images();`. The row stays, with `images_purged_at` set, and the review page shows "Image deleted after review".

---

## 2. Deploy for testing on phones (free, HTTPS)

**Current test deployment** (Cloudflare Workers, built from `main`; simulated data only):

| Portal | Sign-in link |
|---|---|
| Resident app (install on phones) | <https://cuencaconnect.cuenca-batangas.workers.dev/app/login> |
| Admin Command Center | <https://cuencaconnect.cuenca-batangas.workers.dev/admin/login> |
| Office dashboard | <https://cuencaconnect.cuenca-batangas.workers.dev/office/login> |

If this address changes, update the Supabase **URL Configuration** (Site URL and Redirect URLs) and this table. Testers must install the app and turn on notifications again, because both are tied to the exact address.

Phones allow GPS and installing the app only on **HTTPS** sites. The camera works through the photo picker either way. This setup uses two free services:
- **Supabase Cloud** (free plan): database, auth, storage and realtime;
- **Netlify** or **Cloudflare Pages** (free plans): hosts the app with automatic HTTPS.

The repository already contains `netlify.toml` (Netlify) and `public/_headers` (Cloudflare Pages), which provide the single-page-app fallback and the security headers. Use part B or part D.

### A. Supabase Cloud
1. Create a free project at <https://supabase.com/dashboard>, choosing the region closest to the Philippines (Singapore). Save the database password in a password manager, **not** in the repository.
2. Link the project and apply the migrations from your computer:
   ```bash
   npx supabase login
   ```
   ```bash
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```
   ```bash
   npx supabase db push --remote
   ```
   Keep `--remote`: Supabase CLI 3 otherwise targets the local database.
3. Load the safe seed data **after** step 2 has applied the migrations. In the dashboard, open **SQL Editor** and run the contents of `supabase/seed/reference_data.sql`, then `supabase/seed/simulated_reports.sql`, then `supabase/seed/simulated_civic.sql`. **Do not run `supabase/seed.sql`** on the hosted project, because it creates accounts with a published password.
4. Configure Auth (dashboard → **Authentication**):
   - **URL Configuration:** set the Site URL to `https://YOUR-SITE.netlify.app` and add `https://YOUR-SITE.netlify.app/**` to Redirect URLs. You will know the Netlify address after part B; come back to this step then.
   - **Sign In / Providers → Email:** keep **Confirm email** turned on.
   - **Password security:** set the minimum length to 8 and require letters and digits. This matches the app and `supabase/config.jsonc`, which only applies to the local stack.
5. Create your administrator account by following [`docs/provisioning-staff.md`](docs/provisioning-staff.md), using a strong password of your own.
6. After every later `git pull` that adds migrations, run `npx supabase db push --remote` again, then any new `supabase/seed/simulated_*.sql` file in the SQL Editor (they are safe to run twice).
7. Copy the **Project URL** and the **anon (public) key** from **Project Settings → API**. Never put the `service_role` key in the app or in Netlify.

### B. Netlify
1. Sign in at <https://app.netlify.com> with GitHub, choose **Add new site → Import an existing project**, and pick the `CuencaConnect` repository and branch. Netlify reads the build settings from `netlify.toml`.
2. Before deploying, add the environment variables under **Site configuration → Environment variables**:
   - `VITE_SUPABASE_URL`: the Project URL
   - `VITE_SUPABASE_ANON_KEY`: the anon key
3. Deploy. The site is published at `https://YOUR-SITE.netlify.app`, with HTTPS already enabled.
4. Go back to step A.4 and enter this address in Supabase Auth.

### C. Test on real phones
1. On the phone, open `https://YOUR-SITE.netlify.app/app` and register a resident account. Confirm the email.
2. On the phone, open **Verify My ID** and submit a photo of a sample ID (never a real ID during testing). Approve it as an admin at `/admin/verifications`.
3. Work through this checklist:

| Check | Android (Chrome) | iPhone (Safari, iOS 16.4 or later) |
|---|---|---|
| Install | Menu → **Install App**, or the in-app **Install App** button | **Share → Add to Home Screen** |
| GPS | Allow location when asked; the pin and accuracy circle appear | Allow location; check that **Settings → Privacy → Location Services → Safari Websites** is on |
| Correct location | Drag the pin or tap the map | Same |
| Camera | **Take Photo** opens the rear camera | **Take photo → Take Photo** |
| Offline | Turn on airplane mode: the offline banner appears; send a report and it is **saved on this phone**; turn airplane mode off and it is sent automatically | Same |
| Live alerts | Keep **Alerts** open; broadcast from `/admin/alerts` on a computer | Same |

**Troubleshooting**
- **"The location is outside the Municipality of Cuenca":** you are testing outside Cuenca. Drag the pin into town. Reports are limited to the municipality on purpose.
- **No location prompt:** reset the site's location permission in the browser settings and reload.
- **The app looks out of date after a new deploy:** close and reopen the installed app. The service worker updates in the background.
- **Supabase project paused:** free projects pause after a week without activity. Restore it from the dashboard.

**Other free hosts.** Cloudflare Pages is supported by the repository; see [Deploy on Cloudflare Pages](#d-deploy-on-cloudflare-pages). Vercel also works, but needs the same single-page-app fallback (every path served by `index.html`) and the headers from `netlify.toml`, configured in its own format.

### D. Deploy on Cloudflare Pages
Cloudflare Pages is a free alternative to Netlify (part B), for example when the Netlify build credits run out. Both can be used at the same time; `netlify.toml` stays in the repository.

What the repository provides:
- **Security and cache headers:** `public/_headers` (copied to `dist/_headers` by the build) sets the same headers as `netlify.toml`: Content-Security-Policy, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, `no-cache` for `/service-worker.js` and `/manifest.webmanifest`, and `immutable` for `/assets/*`.
- **Every route serves `index.html`:** Cloudflare Pages does this automatically for a single-page app when the build has no top-level `404.html`. The repository therefore has no `404.html` and no `_redirects` file (Cloudflare rejects a `/* /index.html 200` rule as a loop).
- **A guard test:** `src/test/deploy-config.test.ts` fails if `public/_headers` and `netlify.toml` stop setting the same headers, or if a `404.html` or `_redirects` file is added. Change both files together.
- Netlify deletes `dist/_headers` after its build (see `netlify.toml`), so it does not send each header twice.

Steps:
1. Complete part A (Supabase Cloud) first.
2. Sign in at <https://dash.cloudflare.com>, open **Workers & Pages → Create → Pages → Connect to Git**, authorize GitHub, and pick the `CuencaConnect` repository and the branch to publish.
3. Build settings:
   - **Framework preset:** None (or Vite)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Under **Environment variables (advanced)**, add for Production (and Preview, if used):
   - `NODE_VERSION`: `22`
   - `VITE_SUPABASE_URL`: the Project URL
   - `VITE_SUPABASE_ANON_KEY`: the anon key
   - `VITE_VAPID_PUBLIC_KEY`: the **public** VAPID key (optional; only for Web Push)

   Use only the anon key. Never add the `service_role` key, the VAPID private key, or any other secret: every `VITE_` variable is built into the public JavaScript.
5. Select **Save and Deploy**. The site is published at `https://YOUR-PROJECT.pages.dev`, with HTTPS already enabled. Each later push to the branch deploys again.
6. In Supabase (step A.4, **URL Configuration**), set the Site URL to `https://YOUR-PROJECT.pages.dev` and add `https://YOUR-PROJECT.pages.dev/**` to Redirect URLs. If Netlify is still in use, keep its address in Redirect URLs too.
7. Check the deployment from a computer:
   ```bash
   curl -sI https://YOUR-PROJECT.pages.dev/app/report/emergency
   ```
   The answer should be `200` with `content-type: text/html` and the `content-security-policy` and `strict-transport-security` headers. `/service-worker.js` should show `cache-control: no-cache`.
8. Test on phones as in part C, using the `pages.dev` address.

To preview the production build locally with Cloudflare's own server (optional): run `npm run build`, then `npx wrangler pages dev dist`.

#### If the dashboard has no Pages option (deploy as a Worker)
Newer Cloudflare dashboards offer only **Create application → From Git repository**, which creates a **Worker**. The repository supports this too: `wrangler.jsonc` publishes `dist/` as static assets, answers every route that is not a file with `index.html` (`not_found_handling: "single-page-application"`), and the same `public/_headers` file supplies the headers.

1. **Workers & Pages → Create application → From Git repository → Connect GitHub**, then select `ewanko-W/CuencaConnect`.
2. **Set up your application:**
   - **Project name:** `cuencaconnect` (must match `name` in `wrangler.jsonc`)
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - **Preview command:** keep the default
3. Under **Advanced settings** (or, after the first deploy, **Settings → Build**):
   - **Branch:** the branch that contains `wrangler.jsonc`.
   - **Build variables:** `NODE_VERSION=22`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and optionally `VITE_VAPID_PUBLIC_KEY`. They must be **build** variables, because Vite builds them into the app; runtime variables are not seen by the build. Anon key only.
4. Select **Deploy**. The site is published at `https://cuencaconnect.<your-subdomain>.workers.dev`. If the first build ran before the variables were set, select **Retry deployment** after adding them.
5. Use that address in Supabase **URL Configuration** (step 6 above) and check it with `curl -sI` (step 7).
6. Every push to the production branch (`main`) builds and deploys again. Saving settings or merging before the settings were fixed does not start a build; push a new commit instead (**Retry build** reruns the old commit).
7. If **Settings → Build → API token** shows "Configured API token unavailable", choose **Create new token** and save, otherwise builds cannot deploy.

---

## 3. Features

### Resident app (`/app`)
| Feature | Route | Who |
|---|---|---|
| Two report cards at the top of Home: **Report an Emergency** and **Report a Community Issue** (see [Report types](#report-types)); the **Report** tab opens the Emergency form | `/app` | All residents |
| Emergency Report: a **Call a Hotline** section (911 and the MDRRMO, BFP, and PNP hotlines), GPS with a draggable pin, camera photos (up to 3), one video (up to 60 seconds), one to three Emergency categories, a description, and the barangay; saved on the phone when offline; a link to **Report a Community Issue Instead**; next to **Send Report**, a lock-icon note that the resident's name is never shown to other residents or responding offices, only to the municipal administrator (also on the Community Issue form and on the resident's report page) | `/app/report/emergency` | Verified residents |
| Community Issue Report: the same form with the Community Issue categories, a note to use the Emergency form or call a hotline in an emergency, and a hint not to name people or describe anyone's illness under Health and Sanitation | `/app/report/issue` | Verified residents |
| Similar report warning: while the form is filled in, the app looks for active reports of the same type with a shared category nearby (within 150 m and 24 hours by default; medical and crime reports by barangay only) and shows **A Similar Report May Already Exist** with **Confirm This Report Instead** or **Send My Report Anyway**; it never blocks or delays sending and is skipped offline | `/app/report/emergency`, `/app/report/issue` | Verified residents |
| Report type badges on My Reports and the report page; if a community issue is marked as urgent (critical), the report page advises calling a hotline | `/app/reports`, `/app/reports/:id` | The reporter |
| My reports, with unsent drafts (Retry / Delete), a status timeline, and each office's status; statuses update live, reports with a new update are marked **New Update**, and the **My Reports** tab shows the number of unread updates (opening a report marks them as read) | `/app/reports` | Verified residents |
| Reports in my barangays (own and followed): exact pins for most reports; medical and crime reports only by barangay and date; **Confirm / Dispute** (one vote per user per report, only in the resident's own and followed barangays; a vote can always be withdrawn); no device location used | `/app/map` | Verified residents |
| ID verification: choose an ID type, take or upload the front photo (the back is optional; photos are compressed on the phone), read what is stored, and submit; then see "We Are Reviewing Your ID", the approval, or the reason for a rejection with **Submit Again**. Decisions arrive live (a dot on the Profile icon and "New" on Profile until this page is opened) and, with push on, as a notification. Profile and every "Requires a Verified Account" notice link here | `/app/verify` | Residents |
| Alerts in English or Filipino, delivered live; My barangays or All of Cuenca | `/app/alerts` | All residents |
| Profile: language, up to 5 followed barangays, and **Notifications**: Web Push on or off for this device, and the **Report Updates** switch (on by default) for status updates on the resident's own reports | `/app/profile` | All residents |
| Report status notifications: when a report is accepted, sent to offices, received, in progress, resolved, not accepted, marked as duplicate, reopened, or moved to the other report type, the reporter gets one update in the app and, if push is on, a notification in their language that opens the report (it never shows the description, remarks, or reasons) | `/app/reports/:id` | The reporter |
| Hotlines and offices, with office hours and a link to each office's services, then **Other Contacts** (such as the municipal hall, hospitals, and barangay halls); every number can be tapped to call | `/app/directory` | All residents |
| Home: Community links and the latest news (pinned posts first, filter by category) | `/app` | All residents |
| News and announcements: advisories, news, events and ordinances for all of Cuenca or the resident's barangay | `/app/news`, `/app/news/:id` | All residents |
| Citizen's Charter (service guide): search by keyword or office; requirements checklist, numbered steps, fees (for information only), processing time, office hours and numbers | `/app/services`, `/app/services/:id` | All residents |
| Project Transparency Board: municipal projects as a list or on a map, filtered by status, barangay, or "Projects I follow"; budget, fund source, contractor, schedule, progress bar, photos, and progress updates; Follow | `/app/projects`, `/app/projects/:id` | All residents |
| Project rating: one 1–5 star rating per resident per project, changeable but not removable, with no comments; only for projects whose work has started; the public sees only the average and the count | `/app/projects/:id` | ID-verified residents with the current privacy notice |
| Polls: read the questions of open, upcoming, and closed polls for the resident's barangay or all of Cuenca | `/app/polls`, `/app/polls/:id` | All residents |
| Voting: one secret vote per poll, which cannot be changed or withdrawn, while the poll is open; results (bars with counts and percentages) after voting or once the poll closes | `/app/polls/:id` | ID-verified residents with the current privacy notice |
| Suggestion Box: a topic and a message (at most 5 a day), with an emergency reminder; the history of the resident's own suggestions with their status and the admin's reply | `/app/suggestions` | Sending: ID-verified residents with the current privacy notice; history: the author |
| My participation (Home): the resident's own counts of reports sent, confirmations given, polls answered, and suggestions sent | `/app` | All residents (own activity only) |
| Weather in Cuenca (top of Home, with the greeting on a photo of Cuenca's hills; the two report cards follow side by side): current temperature, feels-like temperature, condition with an icon, humidity, wind, chance of rain, today's high and low, and a sliding forecast for the next 6 days (swipe, or the arrow buttons), for the Cuenca town centre; a travel notice when rain or wind is high; a link to PAGASA advisories and the Open-Meteo credit | `/app` | All residents |

### Command Center (`/admin`)
| Feature | Route |
|---|---|
| Map and priority table with filters and the **All Reports / Emergencies / Community Issues** tabs (`?type=` in the address); round pins for emergencies and rounded squares for community issues, with a legend; the Critical panel always lists every open critical report of both types | `/admin/command` |
| Critical report alerts on every admin page: a banner with the category, barangay, and time (**Open Report**, **Mark as Seen**), a repeating tone (**Enable Sound**, **Mute Sound**), and the count in the tab title, e.g. "(2) Critical Report - CuencaConnect". Marking as seen affects only that admin; the Critical panel keeps every open critical report | every `/admin` page |
| **Turn On Notifications** in the admin header: a notification on the computer ("Critical Report: Fire, Barangay Dita") that stays until it is clicked, even when the dashboard is closed | every `/admin` page |
| Report detail: the reporter's name (labelled "visible to administrators only"; offices and residents can never see it), triage result, review (accept, reject, duplicate, reopen), routing to one or more offices of the report's type with each office's status and return reason, removing an office that has not started, **Reclassify Report** (move it to the other type with new categories and a required reason, once no office is working on it; **Reclassify as Emergency** comes first for a critical community issue), timeline, and routing history; **Possible Duplicates** (reports with a shared category nearby and close in time, with descriptions and links) | `/admin/command/:id` |
| Broadcast alerts in English (required) and Filipino (optional) to all of Cuenca or to selected barangays, with a warning when the text seems to contain personal data; sent as notifications to subscribed devices | `/admin/alerts` |
| English and Filipino keyword lists, triage preview, community thresholds, and the similar-report radius (50 to 1000 m) and time window (1 to 72 hours) | `/admin/keywords` |
| News: drafts, publishing to all of Cuenca or selected barangays, pinning, archiving, a photo (public, without faces or personal data), and the personal-data warning | `/admin/announcements` |
| Citizen's Charter: each office's hours and contact numbers, and its services with reorderable requirements and steps, published or kept as drafts | `/admin/services` |
| Projects: create, edit, publish, or delete a project with its location on the map; up to 10 photos; progress updates (the latest one sets the progress percentage) | `/admin/projects`, `/admin/projects/new`, `/admin/projects/:id` |
| Polls: create a poll with 2 to 6 answers for all of Cuenca or selected barangays, with opening and closing times; once it has a vote it is read-only and can only be closed early; totals overall and per barangay (barangays with fewer than 3 votes grouped) | `/admin/polls`, `/admin/polls/new`, `/admin/polls/:id` |
| Suggestions: an inbox filtered by status and topic, showing the sender's barangay (not the name); reply and change the status ("Answered" needs a reply) | `/admin/suggestions` |
| Directory: edit each responding office's name, hotline, contact information, and active status (the code and report type are read-only; an office that still has open reports cannot be deactivated), and add, edit, deactivate, or activate other contacts; every change is audited | `/admin/directory` |
| ID Verifications (sidebar badge with the number waiting): pending requests oldest first, a warning if image deletion is overdue; the review page shows the resident's name, barangay, and ID type, loads each side of the ID only on request through a link that expires after about a minute (every view is audited), and offers **Approve** or **Reject** with a required reason | `/admin/verifications`, `/admin/verifications/:id` |
| Accepted ID types: add, rename, reorder, activate, or deactivate | `/admin/verifications/id-types` |
| Append-only audit log of admin actions, with filters for ID verifications, ID types, offices, and directory contacts | `/admin/audit` |
| Test Timing Log (testing only, off by default): turn the log on or off, Clear Log, Test Settings for this computer, the Summary of Times, Data Transmission, Report Times, and Alert Times tables, a **Report Type** filter, and CSV export (with `report_type`), including the GPS test reports | `/admin/timing` |

### Report types
Following the SMILE SAFE model of Taytay, Rizal, reporting is split into two types. Each category belongs to exactly one type, and an office receives only reports of its own type (`offices.handles_type`; enforced by `route_report`). A report has one type and one to three categories of that type.

| Type | Category (English / Filipino) | Suggested office(s) |
|---|---|---|
| Emergency | Fire / Sunog | BFP |
| Emergency | Flood or Landslide / Baha o Pagguho ng Lupa | MDRRMO |
| Emergency | Medical Emergency / Medikal na Emergency (sensitive) | MDRRMO |
| Emergency | Road Accident / Aksidente sa Daan | MDRRMO, PNP |
| Emergency | Crime or Peace and Order / Krimen o Kapayapaan at Kaayusan (sensitive) | PNP |
| Emergency | Other Emergency / Iba pang Emergency | MDRRMO |
| Community Issue | Road, Bridge, or Drainage / Daan, Tulay, o Kanal | MEO |
| Community Issue | Streetlights and Public Utilities / Ilaw sa Kalye at Pampublikong Serbisyo | MEO |
| Community Issue | Garbage and Environment / Basura at Kapaligiran | MENRO |
| Community Issue | Health and Sanitation / Kalusugan at Kalinisan | MHO |
| Community Issue | Other Community Issue / Iba pang Isyu sa Komunidad | none (the admin decides) |

- **Triage** works the same for both types (keywords, severity, escalate-only). A community issue whose text signals danger to life (for example "live wire" or "nakuryente") is marked critical and appears in the Critical panel, the banner, and the critical push like any emergency.
- **Reclassification.** Only an admin can move a report to the other type (`reclassify_report`), with a reason and categories of the new type, after the offices working on it have returned it or been removed. It is written to the routing history and the audit log, triage runs again (a critical report stays critical), and the reporter is told "Your report was moved to Emergency Reports." or "... to Community Issues."
- **Existing data.** The migration gave every existing report a type: a report with a Fire, Flood, Medical, or Crime category, or a critical "Other" report, became an Emergency; the rest became Community Issues. "Other" became Other Emergency or Other Community Issue, categories of the other type were removed (one `report.type_migrated` audit row per changed report keeps the old list), and existing routes were not changed.

### Evaluating the similar report warning
Each report records whether the warning was shown before it was sent (`reports.similar_warning_shown`). For the evaluation, run this in the SQL editor:

```sql
select count(*) filter (where similar_warning_shown) as sent_after_warning,
       count(*) as all_reports
from public.reports;
```

Confirmations given instead of a new report are counted as ordinary votes (`report_votes`). See `docs/triage-and-community-verification.md`, Section 3.

### Running the Timing Tests
The Chapter III Responsiveness Test and Data Transmission Test use the test timing log at `/admin/timing`. It is **off by default**; while it is off nothing is recorded, and the app behaves the same with it on or off. It records only times, the round trip, a device label, the network, and an error type: never report text, locations, or names.

**What is measured**

| Interval | From | To |
|---|---|---|
| Send to Stored | The resident taps Send (`report_send_tapped`) | The database stores the report (`report_stored`) |
| Stored to Dashboard | `report_stored` | The report row first appears on an admin's Command Center after the Realtime update (`report_shown_on_dashboard`) |
| Send to Dashboard | `report_send_tapped` | `report_shown_on_dashboard` |
| Stored to Critical Banner | `report_stored` | The critical report banner first shows the report (`critical_banner_shown`) |
| Created to Push Sent | The alert is saved (`alert_created`) | The push service accepts the first notification (`push_sent`) |
| Created to Shown | `alert_created` | The alert first appears in the app on each device (`alert_shown_in_app`) |

Device clocks are corrected to the server clock with the midpoint method: offset = server time − (send time + receive time) / 2, using the fastest of three requests to `server_now()` per session and again after reconnecting. The correction is accurate to within half the round trip (`round_trip_ms`, usually under 0.1 s on Wi-Fi). The summary gives the number of trials (n), the mean, the sample standard deviation (n − 1), the minimum, and the maximum. Reports that went through the offline outbox are excluded from the time statistics and counted separately.

For the Data Transmission Test, every tap of Send is an attempt. A **success** is a report delivered at once. Failures include reports refused by a rule, reports saved to the outbox (even if delivered later), and taps with no result. Success rate = successes ÷ attempts × 100.

**Steps**
1. Apply the migrations (`npx supabase db push`). Set up Web Push (above) if push times are measured.
2. On the admin computer, open `/admin/timing` and select **Turn On Timing Log**.
3. On each test device, sign in (or reload the app). In **Profile → Test Settings**, enter a device label such as "Phone A" (never a person's name) and choose **Wi-Fi** or **Cellular Data**. Set the admin computer's label in Test Settings on `/admin/timing`.
4. Keep `/admin/command` open in a visible tab on the admin computer, with all filters cleared. Background tabs are slowed down by the browser and would add delay.
5. Run at least **30 trials per condition** (for example, 30 on Wi-Fi and 30 on Cellular Data). For each report trial, send a report from a phone and wait until it appears on the dashboard. Use a critical keyword (for example, "sunog") for critical banner trials. For alert trials, broadcast an alert while the residents' phones have the app open. Change the network setting in Test Settings when you change networks.
6. Watch the **Target** column of the Data Transmission table, which shows how many trials are still needed for each network.
7. Select **Export CSV** for each table. The files open in Excel (UTF-8; times in ISO 8601 UTC; intervals in seconds).
8. **GPS Localization Test:** send reports from points whose coordinates you measured on site, then select **Export GPS Test Reports**. Fill in `reference_lat` and `reference_lng`, and compute the error in metres in column L with the haversine formula (row 2):
   ```
   =2*6371000*ASIN(SQRT(SIN(RADIANS(J2-E2)/2)^2+COS(RADIANS(E2))*COS(RADIANS(J2))*SIN(RADIANS(K2-F2)/2)^2))
   ```
   This file contains coordinates: keep it confidential and delete it after the analysis.
9. When testing is finished, select **Turn Off Timing Log**, then **Clear Log**. Both actions are written to the Audit Log. Reject the test reports at `/admin/command` (reason: "System test") so they do not stay in the queue.

**Limitations.** "Shown" means the browser drew the item on the screen, not that a person noticed it. Push Sent is when the push service accepted the notification, not when the phone displayed it. Events that cannot be uploaded are kept on the device (at most 200) and sent later, so a device that is reset before reconnecting loses them. The log holds at most 20,000 events.

### Weather in Cuenca (Open-Meteo)
The card is informational only: it never creates alerts or reports. The same rules apply to the Flutter app later.

| Item | Rule |
|---|---|
| Request | `GET https://api.open-meteo.com/v1/forecast` (no API key, no cookies, no referrer) with `latitude`, `longitude` (2 decimals), `current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day`, `daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max`, `wind_speed_unit=kmh`, `timezone=Asia/Manila`, `forecast_days=7` (today and the next 6 days) |
| Place | Always the Cuenca town centre (13.9094, 121.0503). The device location is never used. |
| Condition | The WMO `weather_code` is mapped to 12 short labels (English and Filipino) and icons in `src/lib/weather/weather.ts` (`weatherCondition`). |
| Chance of rain | Today's `precipitation_probability_max` |
| Greeting | "Good Morning" (4:00 to 11:59), "Good Afternoon" (12:00 to 17:59), or "Good Evening", by the Manila clock (`src/lib/greeting.ts`), then the resident's display name. |
| Next 6 days | A row that slides (scroll snap): "Tomorrow" first, then the weekday, date, condition, high and low, and chance of rain with a small bar. The arrow buttons ("Show earlier days", "Show later days") and position dots appear only when the days do not fit; the row can also be focused and scrolled with the keyboard; smooth scrolling is off with reduced motion. |
| Cache | One entry in `localStorage` (`cc.weather.v2`), reused for 30 minutes; it holds only the forecast. "Last updated" shows when it was fetched. Entries from the earlier version (`cc.weather.v1`, `cc.weather.place`) are removed. |
| Offline | If the request fails, saved weather up to 24 hours old is shown with an offline note; otherwise a friendly message with a retry button. |
| Travel notice | "Weather may affect travel. Check official advisories." when today's chance of rain is 70% or more or the wind is 40 km/h or more. |
| Credit | "Weather data by Open-Meteo.com" (CC BY 4.0) and a link to PAGASA advisories under the card. |

The Netlify Content Security Policy allows `https://api.open-meteo.com` in `connect-src`.

### Office dashboard (`/office`)
Sign in as `bfp.staff@example.test` to see what the Bureau of Fire Protection sees. The demo data routes reports to BFP in every status.

| Feature | Route |
|---|---|
| Inbox: counts by the office's own status, filters (status, category, date range), critical reports highlighted | `/office` |
| Report: details, photos, video, and map; Mark as received, in progress, or resolved; remarks; Return to the municipality with a reason; the other offices on the report and their statuses (never their remarks); the reporter's name is not shown | `/office/reports/:id` |

### Title Case
Headings, navigation labels, and button labels use Title Case (APA 7) in English and Filipino, for example **My Participation**, **Reports in My Barangays**, and **Aking mga Ulat**. Minor words of three letters or fewer stay lowercase unless they come first; Filipino function words (at, ng, sa, ang, mga, na, para, bilang) and the root after an affix hyphen (**I-save**) stay lowercase too. Messages and other sentences keep sentence case. The rule is in `src/i18n/titleCase.ts`, and `src/test/title-case.test.ts` checks every such label, so new screens must follow it.

## 4. Security and privacy
- **Database-enforced access.** Row Level Security is enabled on every table, and business rules live in the database. Each rule is covered by pgTAP tests (`supabase/tests`).
- **Secrets.** Secrets stay out of Git: `.env.local` is ignored, and `npm run check:secrets` scans tracked files. The anon key is public by design, and RLS protects the data.
- **Uploads.** Photos go to a private bucket: JPEG, PNG or WebP only, 5 MB each, at most 3 per report, and only for the uploader's own open report. Photos are re-encoded on the phone, which removes the hidden GPS data in the image file. One video per report goes to a second private bucket (`report-videos`): MP4, MOV or WebM, 50 MB, 60 seconds, uploaded with resumable (TUS) upload. The duration is read from the video's metadata on the phone; the free tier has no server-side media processing, so videos are not re-encoded and may keep the phone's location metadata. Only the reporter and administrators can view them.
- **Civic content.** News and Citizen's Charter content is written only by administrators, and residents see only published content (news only for all of Cuenca or their own barangay). News photos go to the public `civic-media` bucket, which only administrators can write to. Every administrator change is recorded in the audit log.
- **Projects.** Only administrators write projects, photos, and progress updates; residents see only published projects, and office staff also see their own office's drafts. A project has no comments. Ratings are limited to one per resident per project (primary key), only for ID-verified residents with the current privacy notice and only once work has started. Individual ratings are visible only to the resident who gave them, not even to administrators; everyone else sees only the average and the count (`project_rating_summary`).
- **Polls (secret ballot).** One vote per resident per poll (primary key), only from ID-verified residents with the current privacy notice, while the poll is open and only for their barangay; a vote cannot be changed or withdrawn. Residents read only their own vote; administrators cannot read individual votes at all, and votes are never written to the audit log. Results are totals only (`poll_results`), shown to residents after they vote or once the poll closes. Per-barangay totals are for administrators only and group barangays with fewer than 3 votes, so a single vote cannot be singled out. A poll is locked after its first vote.
- **Suggestions.** Visible only to their author and to administrators (office staff see none). The inbox shows the sender's barangay, not the name. Residents cannot change or delete a suggestion; administrators can change only the status and the reply, and those changes are audited.
- **Weather.** The weather card calls Open-Meteo from the browser without credentials or a referrer, always for the Cuenca town centre; the device location is never used. The card never triggers alerts.
- **Data Privacy Act.** Under the Data Privacy Act of 2012 (Republic Act No. 10173), the app collects only what is needed, and the seed data contains no real personal information. ID verification stores only the ID type and the result, never the ID number.
- **ID images.** ID photos go to the private `id-documents` bucket (JPEG, PNG or WebP, 5 MB), into the resident's own folder, only while no request is pending or approved; they are re-encoded on the phone. Nobody reads the bucket directly: administrators view an image only through the `id-image-url` Edge Function, which checks the role, writes an audit row per view, and returns a link valid for 60 seconds. A daily job deletes the images 7 days after the decision (and unsubmitted uploads after 24 hours) and keeps only the ID type, status, dates, and reviewer.

See [`docs/security-review.md`](docs/security-review.md) for the full review.
