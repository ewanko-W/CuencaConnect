# Keyword Triage and Community Verification

This document describes how CuencaConnect assigns priority to incoming reports and how resident votes are interpreted. Both mechanisms run inside the PostgreSQL database, so the client application cannot bypass them.

## 1. Keyword-based priority triage

### 1.1 Where it runs
Triage is a PostgreSQL trigger, `reports_triage`, which executes `public.triage_report()` before each report is inserted. It runs in the same transaction as the insertion. As a result, no report is ever stored without a priority, and neither a modified client nor a failed network call can skip the step.

A Supabase Edge Function was considered and not used, for three reasons:
- It would run after the insert, leaving a window in which a report exists without a priority.
- It would require an extra network hop and service credentials.
- It would duplicate access-control logic that the database already enforces.

### 1.2 Keyword lists
The English (`en`) and Filipino (`fil`) keyword lists are stored in `public.keywords` and edited by administrators at `/admin/keywords`. Each entry has:
- a term (a word or a phrase);
- a severity: `low`, `medium`, `high` or `critical`;
- an optional category hint.

A report whose text matches an active keyword of severity `critical` is marked critical (`is_critical = true`). Lower-severity keywords raise the report's priority without making it critical.

### 1.3 Matching procedure
1. **Normalization.** The report text and each keyword pass through the same function, `public.triage_normalize()`. It converts letters to lowercase, removes accents (so *sunóg* becomes *sunog*), and collapses repeated spaces.
2. **Whole-word matching.** A keyword must appear as a complete word or phrase. Matching uses the PostgreSQL regular-expression word boundaries `\m` and `\M`. Consequently:
   - *baha* (flood) does not match *bahay* (house);
   - *fire* does not match *fireworks* or *bonfire*;
   - *sunog* (fire) does not match *sunugan* (burning site).

   Punctuation, hyphens and emoji count as word boundaries, so *nag-fire*, *SUNOG!!!* and *🔥sunog🔥* all match.
3. **Severity.** A report has one to three categories. Its severity is the highest of two values: the baseline of its most severe category (for example, fire is `high` and road is `low`, so a fire-and-road report starts at `high`) and the most severe matched keyword. Baselines are stored in the `categories` table.
4. **Office suggestion.** Triage sets only `suggested_office_ids`: every active office **of the report's type** whose `handles_categories` contains the category, in the order the resident chose the categories, without repeats (Road Accident therefore suggests both the MDRRMO and the PNP). For *Other Emergency* and *Other Community Issue*, the category hint of the strongest matched keyword is used only when that category belongs to the same type; otherwise *Other Emergency* suggests the MDRRMO and *Other Community Issue* suggests no office, leaving the choice to the administrator. Triage never routes a report; routing remains an administrator decision, made through `route_report`, which accepts only offices of the report's type.

### 1.4 Two report types
Every report is either an **Emergency** (Fire, Flood or Landslide, Medical Emergency, Road Accident, Crime or Peace and Order, Other Emergency; offices MDRRMO, BFP, PNP) or a **Community Issue** (Road, Bridge, or Drainage; Streetlights and Public Utilities; Garbage and Environment; Health and Sanitation; Other Community Issue; offices MHO, MEO, MENRO). Each category belongs to exactly one type (`categories.report_type`), and triggers refuse a category of the other type, so a report never mixes types.

Triage applies the same keyword lists, severity rules, and escalate-only behaviour to **both types**. The type of report does not cap its priority: a community issue whose text matches a critical keyword (for example *live wire*, *nakuryente*, or *electrocuted* under Streetlights) is marked critical and reaches administrators through the Critical panel, the banner, and the critical push exactly like an emergency. The resident who sent it is advised on the report page to call a hotline. An administrator who judges it to be an emergency uses **Reclassify as Emergency** (`reclassify_report`): it needs a reason and categories of the new type, is refused while an office is still working on the report, and is written to the routing history and the audit log. Triage then runs again with the new categories; because triage is escalate-only, the report stays critical.

### 1.5 Re-triage rules
- **Escalate only.** Re-triage can raise a report's severity but never lowers it, and it never clears `is_critical`. Neither votes nor edits to the keyword lists can downgrade an incident that has already been classified critical.
- **List edits apply to open reports.** When an administrator adds, edits or deactivates a keyword, open reports that the new lists would escalate are re-triaged at once. The change is recorded in `audit_log` as `reports.retriaged`. Closed reports are not changed.

### 1.6 Design decision: negation is not interpreted
A report such as *"Walang sunog, usok lang"* ("No fire, just smoke") is still flagged critical. The system deliberately favours recall over precision. A false alarm costs an administrator a few seconds to reject, whereas a missed emergency may cost lives. Negation handling was rejected for a second reason: several critical phrases contain negators themselves, such as *hindi makahinga* ("cannot breathe") and *not breathing*.

## 2. Community verification thresholds

Verified residents may **Confirm** or **Dispute** a nearby report, with one vote per user per report. The votes are compared with three thresholds stored in the single-row table `public.community_thresholds`, which administrators edit at `/admin/keywords`.

**Who may vote.** Verified residents with the current privacy consent may vote only on reports in their own barangay or in a barangay they follow (at most five). This matches what they can see on the map, "Reports in My Barangays", which also uses only the barangays and never the device location. The rule is enforced in the database by the trigger `check_report_vote`, which calls the internal function `user_barangay_ids`; a vote elsewhere is refused with the message "You can confirm or dispute only reports in your barangay or the barangays you follow." A report without a barangay cannot be voted on. Withdrawing a vote is always allowed. Unfollowing a barangay keeps a vote already cast, but the vote can no longer be changed. Restricting votes to familiar barangays makes the community status a better reflection of local knowledge and limits voting on incidents a resident cannot have seen.

| Setting | Default | Meaning |
|---|---|---|
| `min_confirms` | 3 | Minimum confirmations for a report to be *confirmed* |
| `min_disputes` | 3 | Minimum disputes for a report to be *disputed* |
| `dominance_ratio` | 2.0 | How many times one side must outnumber the other |

Let *c* be the number of confirmations and *d* the number of disputes:
- **confirmed** if *c* ≥ `min_confirms` and *c* ≥ `dominance_ratio` × *d*;
- **disputed** if *d* ≥ `min_disputes` and *d* ≥ `dominance_ratio` × *c*;
- **pending** otherwise, which covers both too few votes and contested reports.

The status (`reports.community_status`) is recomputed on every vote, and for all reports whenever the thresholds change. Threshold changes are recorded in `audit_log`.

### 2.1 Effects of the status
| Status | Residents' nearby map | Administrators |
|---|---|---|
| confirmed | Shown, with a "Community-confirmed" badge | Shown, with a badge; confirmations slightly raise priority |
| pending | Shown | Shown |
| disputed (routine report) | Hidden from other residents; the reporter still sees it | Shown, with a "Disputed" badge |
| disputed (**critical** report) | **Shown**, labelled disputed and listed first | **Shown** in the critical panel, still at critical priority |

### 2.2 Critical reports are never hidden by disputes
The following rules hold together:
1. The administrator `SELECT` policy on `reports` has no condition on votes.
2. `nearby_reports` keeps every critical report, even when it is disputed.
3. Votes change only the vote counts and `community_status`, never `severity` or `is_critical`.
4. Priority puts severity first (`priority_score = 100 × severity rank + votes`, with the vote effect capped at ±49), so a disputed critical report always outranks any high-severity report.
5. The Command Center's critical panel lists every open critical report, whatever the filters.

### 2.3 Alerting administrators
The abstract states that administrators are alerted immediately when a report contains critical keywords (flowchart step "Activate Alert if Critical"). Three layers implement this step:

1. **Database.** A report inserted as critical, or whose `is_critical` changes from false to true after a keyword re-triage, calls the `send-report-push` Edge Function through `pg_net` with `{"kind": "critical_report", "report_id": ...}`. Because triage is escalate-only, a report can trigger this at most once.
2. **Web Push.** `critical_push_recipients` returns the push subscriptions of active administrators only (role `admin`, not banned or deleted). The notification names only the main category and the barangay (for example, "Critical Report: Fire, Barangay Dita"), is sent with high urgency, stays on screen until it is clicked, and opens `/admin/command/:id`.
3. **Admin dashboard.** Every `/admin` page shows a banner, plays a repeating tone (after the administrator allows sound), and shows the count in the tab title while the administrator has unseen critical reports (`unseen_critical_reports`).

Each administrator acknowledges a report separately (`acknowledge_critical_report`, written to the audit log). Acknowledging stops only that administrator's banner and tone. It never removes the report from the Critical panel, so rule 5 above still holds.

## 3. Limiting duplicate reports
The abstract states that crowdsourced verification limits duplicate reports. Two features support this without ever delaying a report.

### 3.1 Similar report warning (residents)
While a resident fills in the New Report form, the app calls `similar_reports(lat, lng, categories, barangay)` once a location in Cuenca and at least one category are set (debounced by about 0.6 seconds, and again when they change). The function returns at most three active reports **of the same report type** that share a category with the draft, were created within the time window, and are not the resident's own:

| Setting (`community_thresholds`) | Default | Range | Meaning |
|---|---|---|---|
| `similar_radius_m` | 150 | 50 to 1000 | Search radius around the pin, in metres (`st_dwithin`) |
| `similar_window_hours` | 24 | 1 to 72 | How far back to look, in hours |

For each match the card shows the main category, the distance rounded to 10 m, the time, the status, and the community status. Medical and crime reports are matched by **barangay** instead of by radius and show only the category and the barangay, because a radius search would let a person locate a sensitive report by moving the pin. The description, the reporter, media, and coordinates are never returned.

The resident then chooses:
- **Confirm This Report Instead.** Casts a Confirm vote on the existing report and sends nothing. It is offered only when the voting rule in Section 2 allows it (`can_confirm`).
- **Send My Report Anyway.** Sends the report as usual and records `reports.similar_warning_shown = true`.

The check never blocks or delays sending. It runs in the background, sending never waits for it, and it is skipped silently when the device is offline (drafts are saved to the outbox as before) or when the request fails. Critical reports are therefore sent, triaged, and alerted exactly as before.

### 3.2 Possible duplicates (administrators)
The administrator report page (`/admin/command/:id`) lists up to ten **Possible Duplicates** from `possible_duplicate_reports(report_id)`: reports of the same type with a shared category, within the same radius, and created within the time window before or after the report, of any status. Administrators see the descriptions so they can compare reports before choosing Mark as Duplicate. The function is limited to administrators.

### 3.3 Evaluation measure
The share of reports sent after a warning can be computed for the evaluation chapter:

```sql
select count(*) filter (where similar_warning_shown) as sent_after_warning,
       count(*) as all_reports,
       round(100.0 * count(*) filter (where similar_warning_shown) / nullif(count(*), 0), 1) as percent
from public.reports;
```

A confirmation given instead of a report is counted as an ordinary vote; the flag does not record it.

## 4. Verification
The rules are verified with pgTAP:

| Test file | Coverage |
|---|---|
| `supabase/tests/008_triage_corpus.test.sql` | 31 simulated reports in English, Filipino and Taglish, including 10 that must not be flagged critical, plus re-triage and audit checks (40 assertions) |
| `supabase/tests/009_community_thresholds.test.sql` | Threshold boundaries, map visibility, disputed critical reports, threshold editing and auditing (26 assertions) |
| `supabase/tests/006_keywords_triage.test.sql` | List editing, normalization of terms, and access control |
| `supabase/tests/028_critical_alerts.test.sql` | Administrator alerts: acknowledgements per administrator and append-only, the Critical panel unchanged after acknowledging, recipients limited to active administrators, and the push request on a critical insert and on a false-to-true change only (45 assertions) |
| `supabase/tests/029_vote_barangay_rule.test.sql` | Votes allowed in the own and followed barangays and refused elsewhere (also by direct insert), reports without a barangay, unfollowing, withdrawing, and the existing own-report and closed-report messages (22 assertions) |
| `supabase/tests/030_similar_reports.test.sql` | Radius, time window, shared category, own and closed reports excluded, at most three, rounding, sensitive reports by barangay with no distance or time, `can_confirm`, access by role and consent, possible duplicates for administrators, threshold limits, the `similar_warning_shown` flag, and same-type matching only (42 assertions) |
| `supabase/tests/032_report_types.test.sql` | One type per category, office types, the legacy mapping ("Emergency wins"), every report typed and consistent, `submit_report` refusing mixed or wrong-type categories, direct type changes refused, triage suggestions for both types, and a critical community issue reaching the administrator alerts (48 assertions) |
| `supabase/tests/033_report_type_routing.test.sql` | `route_report` limited to offices of the report's type, existing routes kept, and `reclassify_report`: administrators only, a reason, the other type, categories of that type, no active route, closed reports refused, history, audit, timeline, and the reporter's notification; a critical report stays critical (31 assertions) |

All corpus texts are fictitious.

## 5. Limitations
- **Inflected forms.** Filipino affixes and infixes produce many forms of a word (for example, *nasunugan*). Each variant must be added to the list as a separate keyword; the system does not stem words.
- **Misspellings.** Elongated spellings (*sunoggg*) and misspellings are not matched.
- **Small vote counts.** Community thresholds assume enough verified residents near an incident. In sparsely populated barangays, most reports will remain *pending*. Limiting votes to own and followed barangays reduces the pool of voters further.
- **Similar report matching.** Matching uses only the report type, categories, distance, and time, not the text. Two different incidents close together may be shown as similar, and the same incident reported under different categories is not detected.
- **Report type chosen by the resident.** A resident may choose the wrong form. Critical keywords still flag a community issue for administrators, but a routine emergency sent as a community issue waits in the ordinary queue until an administrator reclassifies it.
- **Starter lists.** The keyword lists in the seed data are drafts. They should be validated with the MDRRMO and native speakers before deployment.
