# Project Status

_Last updated: 2026-12-02 (hosted DB migrated to 2620; D-064 customer portal, D-065 Stripe, D-066 messaging; D-062/D-063 Al Wasl Intelligence (OpenRouter); D-057 mini pitches, D-058 affiliates, D-059 marketing, D-060 finance, D-061 service requests; Phase 02 awaiting B-02)_

| Phase | Status |
|---|---|
| 00 Architecture & specification | **Approved** ("Go", 2026-11-28) |
| 01 Foundation | **COMPLETE — gate PASS (`docs/verification/LAST_RUN.md`, commit `6c98aad`). Awaiting client sign-off.** |
| 02 Facilities, availability, booking engine | **IMPLEMENTED — gate PASS (`pnpm verify`, commit `db723c7`). Sign-off requires the client-confirmed facility layout (B-02, D-034).** |
| Batch A — shell, navigation registry, owner overview | **IMPLEMENTED (uncommitted working tree, 2026-11-29)** — D-041, D-042. Not yet through a full `pnpm verify` gate |
| Academy batch A — directory, contacts, verification, profiles | **IMPLEMENTED (uncommitted, 2026-11-29)** — D-045, migration 0900. Batches B–D gated (see roadmap) |
| Module 01 — booking calendar | **IMPLEMENTED on the DEMO layout (uncommitted, 2026-11-29)** — D-046, no migration. `/app/calendar` live in the sidebar. Production use blocked by B-02 |
| Academy operational set | **IMPLEMENTED on the DEMO layout (uncommitted, 2026-11-29)** — D-048, migration 1200 (applied to the local stack only). Contracts, recurring reservations, training schedules, coaches & representatives, camps, performance, settings live. Invoices/balances (Phase 04) and communications (provider) remain planned |
| Sports & events (games, teams, leagues, tournaments, events, ticketing, parties) | **IMPLEMENTED on the DEMO layout (2026-11-29)** — D-050, migration 1500. Prices recorded, never collected (Phase 04); paid sales and organizer/customer portals not built |
| Sports & events part 2 — match stats, group stage + knockout, ticket QR + camera check-in, organizer portal | **IMPLEMENTED on the DEMO layout (2026-11-29)** — D-051, migration 1600. Also tightened facility/pricing read access to staff |
| Customers (CRM foundation) & memberships — plans/perks, digital card (QR, save/share/print), NFC cards, member desk | **IMPLEMENTED on the DEMO layout (2026-11-30)** — D-052, migration 1700. Prices recorded only; discounts and Wallet passes later |
| D-053 — organizer MFA, member-only games, packages, guardians, migration-1300 record, driver.js pin | **IMPLEMENTED (2026-11-30)** — migration 1800 |
| In-app notification centre | **IMPLEMENTED (2026-11-29)** — D-049, migration 1400. Bell + `/app/notifications` + preferences + REST. Email/WhatsApp delivery not built (provider authorization, Phase 07) |
| Affiliates & commissions, partners, vouchers | **IMPLEMENTED on the DEMO organization (2026-12-01)** — D-058, migrations 2300–2350, nine pages under `/app/affiliates`; applied to the hosted DB and tested live page by page. Commission base / VAT to be confirmed by the accountant |
| Marketing & communications — Gmail inbox, WhatsApp, campaigns, promotions, coupons, automations, retention | **IMPLEMENTED on the DEMO organization (2026-12-01)** — D-059, migrations 2400–2460, seven pages under `/app/marketing`; applied to the hosted DB and tested live page by page. No provider connected: messages are prepared + logged and open in the staff member's own app |
| Finance — revenue dashboard, invoices, payments, refunds, point of sale, inventory, add-ons, expenses, reconciliation, financial reports | **IMPLEMENTED on the DEMO organization (2026-12-01)** — D-060, migrations 2500–2550, ten pages under `/app/finance`; applied to the hosted DB and tested live page by page. No payment provider (D-010); ledger postings and VAT points await the accountant ⚖ |
| Service requests (extras for parties, events, games, bookings) | **IMPLEMENTED on the DEMO organization (2026-12-01)** — D-061, migration 2560, `/app/requests` + party / event / organizer panels; tested live (organizer side by DB test — no DEMO organizer login on the hosted project) |
| Al Wasl Intelligence (AI assistant) | **IMPLEMENTED (2026-12-01)** — D-062, migration 2570, `/app/intelligence` + dashboard panel. Typed read tools; writes are confirm-card proposals. D-063: OpenRouter (or any OpenAI-compatible router) with an ordered model fallback list. Live answers need `AI_API_KEY` + `AI_MODELS` in the Vercel environment; data processing by OpenRouter / model providers open under D-016 |
| Customer portal (Phase 05, portal only) | **IMPLEMENTED (2026-12-02)** — D-064, migration 2600: sign-up, join, online booking, bookings, cancel, invoices, profile; owner settings. Tested live on the DEMO venue with `demo.customer@example.com` (EN/AR, phone width). SEO site intentionally not built (D-047) |
| Online payments (Stripe Checkout) | **IMPLEMENTED, dormant (2026-12-02)** — D-065, migration 2610. Needs sandbox keys for the Phase 04 sandbox end-to-end; live keys need written authorization |
| Messaging providers (Resend, WhatsApp Cloud API) | **IMPLEMENTED, dormant (2026-12-02)** — D-066, migration 2620. Needs keys, a verified sender domain and an approved WhatsApp template |
| 03–11 | Otherwise not started. Execution order: IMPLEMENTATION_ROADMAP.md |

## Hosted database migrations (2026-11-30) — owner-authorized ("APPLY THEM ALL OF THEM")
Hosted Supabase project `alwaslacademyos` (`ap-northeast-1`; region still open under D-016). Findings before applying:
migrations 0100–1300 were already present, applied outside the CLI (empty migration history, CRLF line endings) and from
an **earlier copy of 1200** that lacked the `academy_settings_guard` trigger (the owner-only switch for manager contract
approval). Applied through the Supabase migration API, exact file contents, in order: **1400, 1500, 1600, 1700, 1800**,
plus a repair adding the missing 1200 guard (same statements as the file). Verification: a schema fingerprint was compared
with a local database built from `supabase/migrations/` — functions (line endings ignored), function and table/column
privileges, RLS enabled+forced, columns, constraints, policies, triggers, indexes, views, permissions and system role grants
are **identical** (13/13 categories). No data was read or changed. The Vercel deployment must point at this project
(`DATABASE_URL` as `app_server`, `NEXT_PUBLIC_SUPABASE_URL` / `ANON_KEY`).
**Full gate `pnpm verify` PASS on `09f01ae`** (unit 251, DB 240 × 3 modes, E2E 42, gitleaks clean).
**DEMO sample content + migration 1900 (2026-11-30).** The hosted DEMO organization was loaded with DEMO content through the
app's own functions as the DEMO owner (`scripts/demo-content.sql`: 12 customers, 2 plans + 4 memberships + an NFC card,
packages, guardians, 48 bookings past/upcoming, 4 teams, a league with results and scorers, 3 games incl. a members-only
one, a ticketed event, a party). It exposed a rule-12 bug: bookings, teams, competitions, events, party packages, games,
memberships and customer packages created in a DEMO organization were stored `is_demo = false`. **Migration 1900** adds a
trigger that flags them from the organization (only ever adds the flag; tables whose insert policy already governs
`is_demo` — venues, facilities, pricing, academies — keep their rule) and backfills. Applied locally and to the hosted
project; DB 241/241, `pnpm verify --quick` PASS.

## Venue layout + live site map (2026-11-30) — owner input for B-02
Owner confirmed (satellite image): **3 indoor pitches** in the dome (combinable into one 9-a-side Full Dome), **2 outdoor
pitches**, and the **party area** (birthdays, corporate). The DEMO layout (`demoFacilityConfig`) and the Al Wasl template
(`docs/templates/facility-config.al-wasl.UNCONFIRMED.json`) now carry `OUTDOOR-5` "Outdoor 1" + new `OUTDOOR-2` "Outdoor 2"
on their own physical unit (`OUT-2`, same rules and prices as Outdoor 1); the hosted DEMO venue was updated the same way.
B-02 still needs the signed layout, prices and VAT before a real import. The overview's Live Pitch Status is now a site map
(dome with 3 pitches across | outdoor pitches | party area): live state per zone, countdowns, today's booking timeline with a
now marker, booked share of today, and insights (pitches free now, Full Dome availability, booking ending soon, next arrival).

## Finance (2026-12-01, D-060) — evidence
- Pages (each built, deployed and tested live, EN/AR, phone width; two-person flows with demo.owner + demo.accountant):
  payments (+ receipt), invoices (+ booking tax invoice), refunds, point of sale, add-ons, inventory, expenses,
  reconciliation, revenue dashboard, financial reports (+ CSV export API `/api/v1/finance/export`).
- DB tests (`tests/db/finance.test.ts`): part payments and limits, confirmation of held bookings, reversal; VAT-inclusive
  invoice lines (600 → 571.43 + 28.57), one invoice per booking, payment application, credit notes; refunds under/over the
  threshold, second approver, credit note on invoiced payments, immutability; products / stock / POS (stock limits, VAT per
  line, booking link without price change, void); expenses; blind-count cash drawer with variance approval; audited export.
- Hosted DEMO data: desk payments on past bookings, one booking invoice, a refund, a product catalogue with opening stock
  and sales, five November expenses. Live-test documents (LIVETEST…) stay as reversed / voided / credited DEMO records
  because document numbers must stay gap-free.

## Marketing & communications (2026-12-01, D-059) — evidence
- Pages (each built, deployed and tested on the live site before the next, EN/AR, phone width): WhatsApp desk, Gmail inbox
  (email desk), coupons, promotions, campaigns (+ recipient list), automations, customer retention.
- DB tests (`tests/db/marketing.test.ts`): message log links / isolation / automation key once; coupons (cap, minimum,
  limits, validity, one per booking, void); promotions (engine uses promo price, clipping, overlap AW030, end restores the
  normal price, results, foreign pitches refused); campaigns (consent-only audiences, one message per recipient, filled
  text, results, close); automations (queue per rule, consent for marketing kinds, logged / skipped once, permissions);
  retention (exclusive groups, repeat rate, cohorts, list permissions, at-risk audience).
- Hosted DEMO data: 6 desk messages, coupons WELCOME20 / WINTER50 / COMEBACK15, promotion "DEMO Weekday morning happy hour"
  (25 % off 08:00–16:00), campaign "DEMO Welcome offer for new customers" (2 logged), 5 automation rules (birthday off).
  Live-test records were removed afterwards.

## Affiliates & commissions, partners, vouchers (2026-12-01, D-058) — evidence
- Pages (each built, deployed and tested on the live site before the next): directory, commission rules, referral links,
  commission ledger, payouts (+ statement), affiliate overview (+ live dashboard widgets), performance analytics, partners,
  vouchers & partner offers.
- DB tests (`tests/db/affiliates.test.ts`): permissions and isolation per table; rule precedence, dated immutable versions,
  VAT-exclusive half-up base; commission created once when a referred booking is played; adjustments never below zero;
  referral locked once its commission is approved; payouts — minimum, two different approvers, never paid twice, cancel
  releases, gap-free PAY numbers; vouchers — once per code, limits, validity, paused partner, void with reason.
- Hosted DEMO data: 5 affiliates, 5 codes, 8 referred bookings, 5 % global rule, commissions (paid / approved / rejected),
  PAY-2026-00001 paid via the two-person flow (demo.owner + demo.accountant), PAY-2026-00002 draft; 4 partners, 3 offers.

## Communications desk, loyalty, customer credits (2026-11-30, D-056) — evidence
Migration 2200. `/app/academies/communications` prepares messages from templates (placeholders incl. the academy's outstanding
balance), logs them immutably and opens them in the staff member's own WhatsApp (`wa.me`) or email (`mailto:`) — the system
sends nothing (Phase 07 provider still required for automatic sending). `/app/loyalty`: points ledger (earn / redeem /
signed correction, never negative), rewards, tiers, settings. `/app/credits`: store-credit ledger in fils (top-up with
method, goodwill / refund credit, use, one reversal while unspent; never negative). Tests: `tests/db/engagement.test.ts`
(3, incl. concurrent redeem/spend races); DB 265, unit 258. Applied to the hosted project and fingerprint-verified;
hosted DEMO data: templates, fictional DEMO contacts, logged messages, loyalty points/rewards, credits.

## Academy billing (2026-11-30, D-055) — evidence
Owner request: build "Invoices & payments" and "Outstanding balances". Migration 2100: invoices (draft → issued, gap-free
`INV-YYYY-NNNNN` under a row lock, VAT per line half-up, immutable once issued), manually recorded payments (bank transfer,
cash, card terminal, cheque — receipt `RCT-…`; reversal instead of edit), capped allocations, credit notes (`CN-…`, ≤ outstanding,
proportional VAT), derived `invoice_summary` / `academy_balances` (aging 1–30 / 31–60 / 61–90 / 90+). Pages
`/app/academies/invoices` (+ payments tab), `/app/academies/invoices/[id]` (printable tax invoice), `/app/academies/balances`.
Tests: `tests/db/billing.test.ts` (7: VAT rounding, concurrent numbering, immutability, allocation caps, reversal, credit
limits, aging, RLS/permissions); DB 249/249, unit 258/258. Applied to the hosted project and fingerprint-verified; the
hosted DEMO organization has three fictional DEMO academies with paid, partly paid, overdue, credited and draft invoices
(real academy names from the research directory are deliberately not billed). No payment provider (D-010 open); ⚖ VAT and
tax-invoice fields need the accountant's confirmation before real use.

## Production slowness / crashes (2026-11-30) — root cause
Pooler logs on the hosted project: `(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to
pool_size: 15`. Vercel's `DATABASE_URL` pointed at the Supabase pooler in **session mode (port 5432)**; each server instance
opens up to 10 connections, so a second instance exhausted the pool and pages waited for the 10 s connect timeout, then
failed. Fix: `DATABASE_URL` must use the **transaction pooler (port 6543)** as D-033 requires (owner action in Vercel); the
app now logs a clear error when it sees the session pooler (`poolerModeProblem`, unit-tested). `vercel.json` pins server
functions to `hnd1` (Tokyo), next to the hosted database, removing trans-Pacific round trips per query. This is a
performance placement only; the hosting region decision (D-016, UAE/PDPL) remains open.

## Layout fix (2026-11-30) — evidence
Owner report: an empty strip under the sidebar on long pages. **Root cause:** the sidebar menu (~2 000 px of links) had no
`min-h-0`, and its screen-reader-only labels (`position: absolute`) were positioned against the sticky sidebar, not the
menu — they escaped the menu's scroll area and stretched **every** page to ~1 550 px, leaving empty space and hiding the
lower menu items. Fix: the menu is `relative min-h-0` (scrolls inside the sidebar); the sidebar sits in a full-height
column on desktop; secondary "reason + confirm" forms (cancel, void, undo, block, reject) are behind a "More actions"
toggle; checkboxes align with inputs. New `tests/e2e/layout.spec.ts` visits **every live page** at 1440 px (no sideways
scroll, sidebar column reaches the page bottom, menu does not spill) and at 390 px in English and Arabic (no sideways scroll).

## D-053 clean-up + packages & guardians (2026-11-30) — evidence
**Full gate `pnpm verify` PASS on `953f5f5`** (unit 251, DB 240 × plain PG / real Supabase / pooler, E2E 40, gitleaks clean).
Migration `20261130001800_mfa_organizers_packages_guardians.sql`.
- DB (plain PostgreSQL 17): **240/240** incl. new `packages-guardians` **4/4** (sell, redeem to the balance, 10-way
  concurrent redemption → exactly 3, void, cancel, expired/future refused; guardian links, no self/circular/duplicate,
  read-only refused; member-only game admits only qualifying members) and `sports-2` updated: organizers at aal1 are
  refused and have no permissions; their portal journey runs at aal2.
- Unit **251/251**, typecheck, lint (0 errors), i18n 2 222 keys parity.
- E2E: `memberships` **4/4** (adds package → use 3 → "7 of 10 left", family link by phone → guardians list; axe on
  packages and guardians in en/ar) and `sports` **8/8** (organizer now enrols MFA before reaching the portal).

## Customers & memberships (2026-11-30) — evidence
**Full gate `pnpm verify` PASS on `5adb1f2`** (unit 251, DB 231 × plain PG / real Supabase / pooler, E2E 39, gitleaks clean).
Owner "Go" (D-052). Migration `20261130001700_customers_memberships.sql`.
- DB (plain PostgreSQL 17): `memberships` **4/4** — phone uniqueness, reception creates / accountant reads / marketing sees
  nothing, demo flag inherited, consent needs a timestamp; monthly validity, overlap refused (AW061), card lookup by
  digital code and by NFC UID (separators normalised), UID unique while active, cancel blocks cards; perk balances per
  Dubai month, 12 concurrent requests → exactly 1 granted, void restores, no DELETE; future-dated membership not valid,
  cross-organization and aal1 isolation. **Mutation check:** removing the membership row lock lets 10 of 12 through — caught.
- Unit **251/251**, typecheck, lint (0 errors), i18n 2 166 keys parity; "customers pending" guide tutorial replaced by a live one.
- E2E (real local Supabase, production build): `memberships` **3/3** — plan → customer → membership → digital card with
  QR + saved PNG → desk lookup by code; NFC link → desk tap (reader keystrokes + Enter) → use guest pass (result stays on
  screen, balance 3 left) → cancel blocks the card; axe clean on customers, memberships and profile pages in en/ar.

## Sports & events part 2 (2026-11-29) — evidence
**Full gate `pnpm verify` PASS on `38a2b6b`** (unit 251, DB 222 × plain PG / real Supabase / pooler, E2E 36, gitleaks clean).
Owner-authorized (D-051). Migration `20261129001600_sports_events_2.sql`.
- DB (plain PostgreSQL 17): **222/222** incl. `sports-2` **5/5** — goals ≤ score, wrong team/player refused, result
  below recorded goals refused, soft removal, derived stats; 8 teams → 2 snake-seeded groups → 12 group matches →
  bracket A1 v B2 / B1 v A2, groups locked after, completion only after the final; organizer invites allowed (customer
  invites still refused), request → approval books through the engine (conflict leaves it pending), organizer sees only
  own requests/games/players, cannot self-approve, cancel, or see bookings/prices. The 1500 `sports` tests pass unchanged
  after the fixture refactor.
  **Found by these tests:** organizers could read every pricing rule (facility policies only checked membership) — fixed.
- Unit **251/251**, typecheck, lint (0 errors), i18n 2 048 keys parity.
- E2E (real local Supabase, production build): `sports` **8/8** — adds a recorded goal → top scorers; group stage →
  knockout final; ticket page with QR; organizer signs in → portal (staff pages redirect back) → request → owner approves
  → organizer registers a player; organizer invite link; axe clean on the portal and on all 7 staff pages in en/ar.
  **Found by these tests:** none in the app (two test-script mistakes fixed).

## Sports & events (2026-11-29) — evidence
**Full gate `pnpm verify` PASS on `87cdf1a`** (unit 251, DB 215 × plain PG / real Supabase / pooler, E2E 34, gitleaks clean).
Owner-authorized exception (D-050). Migration `20261129001500_sports_events.sql`.
- DB (plain PostgreSQL 17): `sports` **12/12** — game bookings through the engine (pitch and full-dome conflicts refused,
  0 overlaps), capacity → waitlist → promotion, duplicate phone refused, cancel needs a reason and frees the pitch,
  read-only roles refused (operations allowed); round robin 4/5/3×2 teams (each pair once, no team twice per round),
  standings 3/1/0 with goal difference and completion; knockout 5 teams → 8-slot bracket with 3 byes, penalties,
  advancement, locked results after the next round; match booking + re-booking releases the old slot; ticket type
  quantity and event capacity limits, check-in once (case-insensitive), void/unknown refused, cancellation voids unused
  tickets and frees spaces; party package duration and guest limit; cross-organization and aal1 isolation.
  **Found by these tests:** a knockout match fed by two byes received only one team (UPDATE … FROM applies one joined
  row per target) — fixed with one statement per slot.
- Unit **251/251** (navigation and guide registry updated: two live tutorials replace the pending games/ticketing ones),
  typecheck, lint (0 errors), i18n 1 978 keys parity.
- E2E (real local Supabase, production build): `sports` **6/6** — game + waitlist promotion + double-booking refused;
  teams → league → fixtures → result → table; knockout bye; event ticket type → publish → issue → door check-in once;
  party with package; axe (WCAG 2.2 AA serious/critical) clean on all 7 pages in English and Arabic (RTL).
  **Found by these tests:** transitions without a reason field (publish, close, complete) were rejected as invalid — fixed.

## In-app notification centre (2026-11-29) — evidence
**Full gate `pnpm verify` PASS on `2ab55a6`** (unit 251, DB 190 × plain PG / real Supabase / pooler, E2E 28, gitleaks clean).
Owner-authorized exception (D-049). Migration `20261129001400_notifications.sql`; notifications are derived from
`audit_logs` by one trigger, so no existing module changed. Recorded here before the full gate re-run below it.
- DB (plain PostgreSQL 17): `notifications` **11/11** — fan-out by permission, actor excluded, held → confirmed, cancel
  reason, one notification per recurring series (0 per occurrence), mute/unmute, rolled-back change leaves nothing,
  contract approval request → owner and decision → submitter, role change + member joined, own-rows-only read/update,
  no INSERT/DELETE/other-column UPDATE (42501), nothing at aal1 or cross-organization, retention purge.
  Mutation check: removing the "never notify the actor" condition fails 6 of 11.
  `schema-drift` and `catalog` (RLS forced, policies, no DELETE grants, pinned search_path) green with the new tables.
- Unit **251/251** (incl. 7 new: SQL kinds ⇔ app catalogue, en/ar text for every kind, Dubai-time values, fallbacks,
  link safety; navigation and OpenAPI expectations updated). Typecheck, lint (0 errors), i18n 1 690 keys parity.
- E2E (real local Supabase, production build): auth-flow **6/6** — owner gets "receptionist joined the team" after the
  invitation is accepted, bell badge + dropdown, page, mark all read clears the badge, preference mute/unmute persists
  across reload; axe (WCAG 2.2 AA, serious/critical) clean on `/en|ar/app/notifications`.

## Full gate on all 2026-11-29 work — `pnpm verify` PASS (commit `727823e`, Node 22)
Covers batch A, academy batches, module 01 calendar, academy operational set and booking operations (migrations 0900–1300),
all committed. Unit 244/244 · DB 177/177 on plain PostgreSQL, on real Supabase (direct) and via the Supavisor pooler ·
E2E 27/27 incl. full MFA journey · build, bundle secret scan, dependency audit, gitleaks — all PASS
(`docs/verification/LAST_RUN.md`). Fixed to get there: invalid `<dl>` in the executive KPI grid and `role="img"` around
focusable chart points (axe serious violations on `/ar/app`); the gate now retries `supabase start` and applies pending
migrations to an already-running stack. The "uncommitted / not run" notes below are superseded by this run.
Still open: migration 1300 has no decision record; `driver.js` is pinned with `^` (exact versions required);
`.env.local` on the developer machine points at a hosted project in `ap-northeast-1` while D-016 (region / PDPL) is open.

## Academy operational set (2026-11-29) — evidence
Owner-authorized exception (D-048). Migration `20261129001200_academy_operations.sql`: `academy_settings`, `academy_contracts`
(terms only, versioned, approval), `academy_contract_slots`, `academy_camps`, series links on `recurring_bookings`; workflow
functions over `create_booking_core` (no second availability engine). Owner-only delegation of approval enforced by trigger.
- DB (disposable PostgreSQL 17): **173/173**, incl. 13 new `academy-operations` tests (workflow/approval, immutable approved
  terms, single next version, allocation dates/duplicates/concurrency, conflicts incl. full dome and private bookings, holidays,
  contract end releasing future sessions, camps, permissions, tenant isolation). `schema-drift` is green again (Drizzle mirrors
  for migration 1100's guide tables added).
- Unit **230/230** (incl. 13 new `academy-operations`), typecheck, lint (0 errors), i18n (1 335 keys parity), public E2E 15/15.
- Browser walk-through on a production build against the **local** stack (DEMO QA org + 8 research academies): **47/47** —
  sidebar, settings, contract draft → slot → submit → owner approval, engine preview (holiday skipped) → allocate, duplicate
  allocation refused, recurring list, schedules (move + cancel through the booking service), coaches (add, external/no access,
  deactivate), camp draft → schedule (8 sessions) → shown with capacity, performance (finance columns "—", never 0), renewal v2,
  end contract releasing future sessions, Arabic RTL, dark, 390 px without page overflow, 0 page errors.
  Evidence: `docs/verification/academy-ops/`.
- Found and fixed while testing: shared `Table` wrapper now `relative` (sr-only text in off-screen columns widened the page).
- Migration history on the local stack: 1000 and 1100 had been applied out of band; verified every object, recorded them with
  `migration repair --local`, then applied 1200. **Not applied to any hosted project.**
- `.env.local` now points `DATABASE_URL` at a hosted Supabase pooler (`ap-northeast-1`): the hosted project needs migration
  1200 (requires written authorization) before these pages work there. Hosting region / PDPL is open decision D-016 (B-06).

## Module 01 — booking calendar (2026-11-29) — evidence
Authorized by the owner on 2026-11-29 as an exception to the Phase 03 gate (D-046). Reuses the engine; no schema change.
Files: `src/app/[locale]/(dashboard)/app/calendar/page.tsx`, `src/components/calendar/booking-calendar.tsx`,
`src/modules/bookings/calendar.ts` (pure logic), `src/modules/bookings/server/calendar.ts` (read model), nav entry live,
`calendar` i18n namespace (en/ar), overview preview links to the full calendar (and its invalid default kind `private` → `customer`).
Checks run on Windows / Node 26 (project requires Node 22):
- typecheck, lint (0 errors; 1 pre-existing warning in `tour-provider.tsx`), i18n (1 100 keys parity) — PASS.
- Unit **211/211** (incl. 16 new `booking-calendar`: expired holds, full dome ↔ pitch both ways, min duration, 30/60-minute
  boundaries, mixed-slot rows, current-time position, error mapping; nav expectations updated).
- DB on a disposable PostgreSQL 17 container: **152/153**. New `booking-calendar` 10/10 (pitch side of a full-dome booking,
  simultaneous pitch + full-dome requests → exactly one winner and 0 overlaps, expired hold shown available before cleanup,
  60-minute party slots and 30/60/min-duration rejections, read-only role cannot book). The 1 failure is **pre-existing and
  unrelated**: `schema-drift` — migration 1100 (guide) added `tutorial_preferences` and `user_tutorial_progress` without Drizzle
  mirrors (commit `8eb58b4`).
- Production build PASS; bundle secret scan PASS.
- Rendered QA on a production build against the local Supabase stack, in separate DEMO-flagged QA organizations
  (`demo-cal-qa-*`; the authorized DEMO org was not touched): **38/38 checks**, 0 page errors — six columns fit at 1920
  (255 px) and 1440 (175 px) with no horizontal scroll or clipped headers; 390 px scrolls inside the grid only; hover and
  status filter cause no layout shift; filters/date persist in the URL; HTTP race on one slot → one 201 + one 409; blocked
  cells shown both directions; hold confirmed, booking created (60–180 in 30-minute steps) and cancelled with a reason from
  the UI; NO_PRICE shown as a translated message; week view 7 columns; yesterday has no bookable slots; dark, Arabic RTL;
  current-time marker in every column; overview still renders and links to the calendar.
  Screenshots + report: `docs/verification/module-01-calendar/`.
- **Not run:** full `pnpm verify` (its `.sh` steps do not run under Windows cmd, and it would reset the local Supabase stack),
  real-Supabase/pooler DB runs, E2E specs, gitleaks. Receptionist/accountant role journeys checked at DB + navigation-test
  level, not in the browser.
- Environment note: `.env.local` points `NEXT_PUBLIC_SUPABASE_URL` at a hosted Supabase project while `DATABASE_URL` is local.
  The QA run used process-env overrides to the local stack; `.next` was rebuilt afterwards with the unchanged `.env.local`.

## Academy batch A (2026-11-29) — evidence
Unit 164/164, DB 143/143 (throwaway PostgreSQL 17; incl. 10 academy tests, schema drift, catalogue invariants, permission
matrix), public E2E 14/14, typecheck/lint/i18n (565 keys) PASS. Migration 0900 applied to the local Supabase stack with
`supabase migration up` (no reset). Research file imported into the DEMO org twice: 8 academies + 15 sources, second run
0 new (idempotent). Live API checks on a production build: duplicate → 409, invalid PATCH → 422, manager export → 403.
A pre-existing invitation test was clock-skew sensitive (host vs Docker DB clock); fixed to use the DB clock.

## Batch A (2026-11-29) — evidence
Gap audit: `docs/IMPLEMENTATION_GAP_MATRIX.md`. Checks run on Windows / Node 26 (project requires Node 22 — re-run the
gate on 22): lint, typecheck, i18n (330 keys), **unit 151/151**, **DB 129/129** on a throwaway PostgreSQL 17 container,
production build, bundle secret scan with canary — all PASS. Not run: real-Supabase / pooler DB runs, E2E, gitleaks
(`pnpm verify` would stop and wipe the developer's local Supabase stack). Public E2E (port 3200, Edge): 14/14 after
the branding change; the 12 staff-journey specs need `E2E_SUPABASE=1` and were not run. Overview verified in a
browser as the DEMO manager against 5 DEMO bookings created through `/api/v1/bookings` (en, ar/RTL, dark, 390 px).
Open: no DB-level test yet for the overview metric queries.

## Phase 02 acceptance criteria (IMPLEMENTATION_ROADMAP.md)

| Criterion | Evidence | Status |
|---|---|---|
| Phase 00 spike tests ported | `tests/db/booking-engine.test.ts` "overlap integrity" + validation suites | ✔ |
| Race test ≥ 100 concurrent attempts, 0 overlaps | `booking-race.test.ts`: 240 attempts per run, 0 overlaps, every loser 23P01; found and fixed a deadlock (D-038) | ✔ |
| Late-payment scenario handled | re-confirm when free; `slot_unavailable` when taken, no double booking | ✔ |
| Asia/Dubai boundary tests | booking across local midnight, overnight availability window, local-date reference | ✔ |
| RLS tests | new tables in catalogue invariants; cross-org booking/availability refused; read-only roles | ✔ |
| Gate: client confirms seeded facility configuration | template ready (`docs/templates/facility-config.al-wasl.UNCONFIRMED.json`); importer requires sign-off | **OPEN — B-02** |

Gate run (2026-11-28 22:25 UTC, commit `db723c7`): **PASS** — unit 139, DB 129 on plain PostgreSQL, 129 on real Supabase
direct, 129 through the Supavisor pooler, demo seed, E2E 26/26 (incl. booking API + facilities page axe en/ar), gitleaks clean.
UI walkthrough screenshots were produced from `pnpm dev` against the same local stack (demo data).

## Phase 01 acceptance criteria (IMPLEMENTATION_ROADMAP.md)

| # | Criterion | Local result (this environment) | Needs CI |
|---|---|---|---|
| AC1 | install, build, lint, typecheck, unit, db, e2e pass locally **and in CI** | ✔ lint, typecheck, i18n, unit 126/126, db 75/75 (plain PG) **and 75/75 on real Supabase**, build, bundle scan, **e2e 19/19 on real Supabase** | ✔ gate = `pnpm verify` (D-032) — PASS |
| AC2 | Org A cannot read/write org B; DB denies without permission even if app check bypassed | ✔ plain PG **and real Supabase** | — |
| AC3 | Composite FKs reject cross-org references | ✔ | — |
| AC4 | audit_logs UPDATE/DELETE rejected; membership/role changes audited | ✔ (also TRUNCATE; even the migration role) | — |
| AC5 | Staff without MFA cannot reach `/app/*`; sensitive routes need AAL2 | ✔ DB layer; ✔ gate unit tests; ✔ **real Supabase Auth E2E**: sign-in → forced TOTP enrolment → `/app/staff` refused at aal1 → aal2 dashboard; receptionist refused on `/app/staff` and `/app/audit` | — |
| AC6 | Service-role key absent from client bundles | ✔ scanner + lint rule; both proven to fire on planted violations | — |
| AC7 | en/ar parity; RTL shell screenshot; axe no serious/critical | ✔ 159 keys parity; ✔ RTL + axe on public/auth pages; ✔ **RTL dashboard shell (sidebar on the right) + axe on /ar/app, /ar/app/staff, /en/app, /en/app/audit** | — |
| AC8 | Money/date tests cover rounding and Asia/Dubai midnight | ✔ incl. exhaustive sweeps (0–100 000 fils, every hour of a year) | — |
| AC9 | No secrets in repo; `.env.example` complete | ✔ gitleaks v8.21.2 over full history: 1 finding = RFC 6238 public test vector → reviewed exception (`.gitleaksignore`); clean after | — |

## Gate evidence (D-032 — replaces hosted CI)
`pnpm verify` on commit `6c98aad` (2026-11-28 21:43 UTC): **PASS, 16/16 steps** — install, lint, typecheck, i18n (159 keys),
unit 126/126, build, bundle-secret canary scan, dependency audit, DB 77/77 on plain PostgreSQL, real Supabase stack,
DB 77/77 on real Supabase direct, **DB 77/77 through the Supavisor transaction pooler** (every transaction asserted to arrive
via the pooler), demo seed, E2E 19/19 incl. the full MFA staff journey, gitleaks clean. Report: `docs/verification/LAST_RUN.md`.
Note: documentation files were edited while that run was in progress; tested code is identical to the commit.

## Hosted CI history (superseded)
Run [#1](https://github.com/MansaMusaMogule86/AL-WASL-DOME-OS-/actions/runs/46176517180) on commit `ea1e081`:
**all jobs failed in ~2 s without being assigned a runner** (`runner_id: 0`, no logs, empty check output; `supabase`
skipped as dependent). The workflow parsed (4 jobs were created), so this is an account-level condition — typically an
Actions billing lock, spending limit or exhausted minutes for a private repository. **No test executed in CI; nothing is
claimed from CI.** Consequently AC5 (real-auth MFA journey), AC7 (RTL shell + axe on the dashboard), the real-Supabase
DB run and gitleaks remain **unverified** (B-09).

### Verification on a real Supabase stack (2026-11-28, second session)
Docker Hub became reachable again; `supabase@2.122.1 start` (images from docker.io via `SUPABASE_INTERNAL_IMAGE_REGISTRY`)
ran Postgres 17.11 + Supabase Auth v2.197.0 + Kong locally. Results, all genuine:
- All 5 migrations applied by the Supabase CLI without error (first proof on real Supabase, not the shim).
- DB suite in `TEST_DB_MODE=supabase` (no shim): **75/75**.
- `pnpm seed:demo` via the Auth admin API: DEMO org + 7 staff, `is_demo = true`.
- E2E with `E2E_SUPABASE=1`: **19/19** (first attempt 1 failure = test bug: it navigated before the MFA
  verification redirect completed; the app correctly kept the aal1 session on `/mfa`. Test fixed to await the redirect).
- GitHub CI re-run (run #2, attempt 2) still failed with `runner_id: 0` → B-09 unchanged.

## Environment constraints encountered (honest record)
- Docker Hub rate-limited (429) and public.ecr.aws "data limit exceeded" → no local Supabase stack.
- Running a downloaded Supabase Auth binary locally was refused by the session's permission policy (unverified third-party
  executable). Not worked around.
- ui.shadcn.com registry blocked → components hand-authored (D-024).
- ~~Real-auth E2E only in CI~~ — resolved: executed locally on a real Supabase stack (see above). R-24 closed.

## Pooler verification (R-23, closed)
Through real Supavisor 2.9.13 (transaction mode) the suite exposed a genuine bug: with postgres.js pipelining, plain queries
hung once concurrency exceeded the pool. Fixed with `max_pipeline: 1` (D-033). Also found: the pooler caches password
verifiers, so rotating `app_server`'s password needs a pooler refresh — runbook in SECURITY.md §14.

## Blockers
| ID | Blocker | Needed from | Blocks |
|---|---|---|---|
| B-01 | Playo screenshots + dashboard concept not received (referenced by the 2026-11-29 brief but not attached) | Client | Calendar design (B), add-ons/inventory fields (D) |
| B-02 | Physical layout: Full Dome ↔ 3 indoor pitches? outdoor pitch count? party area sharing? | Client | **Phase 02** |
| B-03 | Crest supplied by the developer 2026-11-29 and integrated (D-044). **Open:** written usage authorization for the Al Wasl crest; clean replacements for `al-wasl-logo-white.png` and `al-wasl-logo-horizontal.png` (current files have background-removal damage and are not used) | Client | Launch |
| B-04 | Payment provider + merchant accounts (D-010) | Client | Phase 04 |
| B-05 | Playo agreement review + export inventory | Client + legal | Phase 11 |
| B-06 | Hosting region + PDPL review (D-016) | Client legal | Any real data |
| B-07 | Accountant review (VAT, revenue recognition, wallet) | Client | Phase 04 |
| B-08 | Native Arabic review of UI copy (R-25) | Client | Launch |
| ~~B-09~~ | ~~GitHub Actions jobs not starting~~ — **resolved by D-032** (client declined paid GitHub; local gate `pnpm verify`) | — | — |

## Known UI follow-ups (from the walkthrough)
- Next.js's development indicator overlaps the "Collapse sidebar" button in `pnpm dev` only (not present in production builds).
- On phones the resources table scrolls horizontally and the "Demo data" badge wraps; acceptable for staff use, to be refined
  with the reception calendar in Phase 03.

## Next phase
Phase 02 (facilities, availability, booking engine) after client sign-off of Phase 01 and resolution of **B-02**.
Run `pnpm verify --quick` before every push and the full `pnpm verify` at every phase gate (R-31).
