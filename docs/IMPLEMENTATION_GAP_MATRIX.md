# Implementation Gap Matrix

_Audited 2026-11-29 against the repository at `c38481e` + the batch-A working tree (D-041, D-042). Source of truth for scope:
`PROJECT_SCOPE.md`, `IMPLEMENTATION_ROADMAP.md`, `DATABASE_SCHEMA.md`, `PERMISSION_MATRIX.md`, and the owner's
"Master Implementation Correction" brief (2026-11-29)._

**Inputs not available to this audit:** the Playo screenshots and the dashboard concept referenced by the brief were
**not attached** (B-01 remains open). Rows that depend on them are marked "needs B-01". Nothing in this matrix was
inferred from those images.

## Status vocabulary

| Status | Meaning (a table, route or placeholder alone is **never** "implemented") |
|---|---|
| **Implemented** | Working UI and/or API + DB functions, permission-gated at app and RLS level, covered by tests that were run |
| **Partial** | Some layers exist (e.g. engine + API) but a required layer is missing (e.g. no UI workflow) |
| **Missing** | No code. May be specified in docs |
| **Blocked** | Cannot proceed without an external decision or input (blocker id given) |
| **Planned** | Missing, with a phase assigned in the roadmap |

**Production readiness** (`R0`–`R3`): R0 none · R1 local/demo only · R2 staging-candidate (all ACs run, docs updated) ·
R3 production (hosting decided, pen-test, restore drill, written go-live). **Nothing is above R1 today:** there is no
hosted environment (B-06/D-016) and Phase 02 is not signed off (B-02).

## Verification of the existing foundation (re-run 2026-11-29, this machine — Windows, Node 26)

| Check | Result | Notes |
|---|---|---|
| lint, typecheck, i18n parity | ✔ | 330 keys × 2 locales |
| Unit tests | ✔ 151/151 | 139 pre-existing + 12 new (navigation registry, Dubai month range) |
| DB tests (plain PostgreSQL 17 + shim, throwaway Docker container) | ✔ 129/129 | includes 240-attempt booking race (0 overlaps), RLS matrix, cross-org isolation, audit immutability |
| Production build + bundle secret scan (canary `DATABASE_URL`) | ✔ | |
| DB tests on real Supabase / via pooler, E2E, gitleaks | **not re-run** | `pnpm verify` ends with `supabase stop --no-backup`, which would wipe the developer's local stack. Public E2E later re-run: 14/14 (staff-journey specs need `E2E_SUPABASE=1`). Last recorded PASS: `docs/verification/LAST_RUN.md` (commit `db723c7`) |
| Phase 01 gate | PASS (recorded) | awaiting client sign-off |
| Phase 02 gate | PASS (recorded) | **sign-off blocked on B-02** (client-confirmed facility layout) |

Environment deviation: Node 26 is installed; the project requires Node 22 (`engines`). All checks above passed on 26, but
the gate must be re-run on Node 22 before sign-off.

---

## 1. Platform foundation (Phase 01)

| Feature | Frontend routes | Backend | Tables | Permissions | Tests | Status | Readiness |
|---|---|---|---|---|---|---|---|
| Sign-in / sign-out / reset | `/[locale]/sign-in`, `/reset-password`, `/update-password` | `modules/authentication/actions.ts` | Supabase Auth, `profiles` | — | unit `auth-gate`, e2e `auth-flow` | Implemented | R1 |
| TOTP MFA, AAL2 for staff | `/[locale]/mfa` | `enrollTotpAction`, `verifyTotpAction`, DB `require_permission` checks aal2 | — | all staff perms need aal2 | e2e MFA journey, DB matrix | Implemented | R1 |
| Organizations, tenancy, RLS (forced) | — | `withRls`, `asCurrentUser` | `organizations`, `venues`, `organization_members`, `organization_settings` | — | `tenant-isolation`, `catalog`, `guards`, `fail-closed` | Implemented | R1 |
| Staff directory, invite, role change, suspend | `/app/staff` | `modules/staff/server/*`, `app.staff_directory`, `app.accept_invitation` | `staff_profiles`, `organization_invitations` | `staff.read`, `staff.manage`, `roles.manage` | `staff-directory`, `audit-and-invitations` | Implemented | R1 |
| Audit log viewer | `/app/audit` | `app.log_event`, triggers | `audit_logs` (immutable) | `audit.read` | `audit-and-invitations` | Implemented | R1 |
| Roles & permissions editor (custom roles) | — | — | `roles`, `permissions`, `role_permissions` (seeded) | `roles.manage` (seeded, unused by UI) | permission matrix (seed only) | Planned (03) | R0 |
| Business settings UI | — | — | `organization_settings` | `organization.settings` | — | Planned (03) | R0 |
| Security center (sessions, MFA reset, break-glass) | — | — | — | — | — | Planned (11) | R0 |
| App shell, command palette, shortcuts, i18n/RTL, light/dark | all `/app/*` | `components/dashboard/app-shell.tsx` | — | — | e2e RTL + axe | Implemented | R1 |
| **Navigation registry, sectioned & permission-aware (batch A, D-041)** | sidebar, palette | `components/dashboard/nav.ts` | — | live items: real permissions; planned items: owner only, never linkable | unit `navigation.test.ts` (9) | **Implemented** | R1 |

## 2. Command center

| Feature | Routes | Backend | Tables | Permissions | Tests | Status | Phase |
|---|---|---|---|---|---|---|---|
| Executive overview — bookings today/month, booked value, utilization, live facility status, upcoming bookings, booking sources, alerts, quick actions (D-042) | `/app` | `modules/dashboard/server/metrics.ts` (RLS, `get_availability`) | `bookings`, `booking_resource_allocations`, `facility_resources`, `operating_hours` | `dashboard.access` + `bookings.read` | unit (month range); **no DB/E2E test for the metric queries yet** | **Partial** — real data for booking metrics; every finance/affiliate/partner metric shows "—" with its phase | A |
| Gross booking revenue / collected payments / outstanding / net after refunds | `/app` tiles show "—" | — | needs `payments`, `invoices`, `refunds`, ledger | finance perms (not seeded) | — | Planned | 04 |
| Revenue trends, recent transactions | — | — | ledger | — | — | Planned | 04 |
| Occupancy heatmap | — | derivable from `bookings` | existing | `bookings.read` | — | Planned | 03 (B) |
| Upcoming games / events | ✔ `/app/games`, `/app/events` | — | ✔ `games`, `events` (1500) | ✔ | ✔ DB + E2E | Implemented (R1, D-050) | 06 |
| Academy revenue | — | — | `academies`, `invoices` | — | — | Planned | 03/04 |
| Affiliate / commission / payout / partner metrics | — | — | see §8 | — | — | Planned | 08 (E) |
| Notifications (in-app) | ✔ bell + `/app/notifications` | ✔ `/api/v1/notifications*` | ✔ `notifications`, `notification_preferences` (1400) | ✔ | ✔ DB 11, unit 7, E2E | Implemented (R1, D-049); email/WhatsApp channels Planned 07 | 07 |
| Al Wasl Intelligence | — | whitelisted read-only report functions (rule 15) | `ai_*` | `intelligence.*` | — | Planned | 09 |
| Official logo | — | — | — | — | — | **Blocked — B-03** (no authorized asset; provisional wordmark bar used) | — |

## 3. Operations (Phase 02 engine, Phase 03 UI)

| Feature | Routes | Backend | Tables | Permissions | Tests | Status | Phase |
|---|---|---|---|---|---|---|---|
| Facilities, physical units, resources, mappings (layout as data, D-034) | `/app/facilities` (read) | `facilities:import`, `listResources` | `facilities`, `physical_units`, `facility_resources`, `facility_resource_mappings` | `facilities.manage` | `facility-config` | Implemented (read UI; editing via importer) | 02 |
| Availability (single authority = PostgreSQL) | `/app/facilities` day grid; `GET /api/v1/availability` | `app.get_availability` | `operating_hours`, `availability_rules`, `pricing_rules` | `bookings.read` | `booking-engine` | Implemented | 02 |
| Booking create / hold / confirm / cancel / move / late payment | **API only** `/api/v1/bookings*` | `app.create_booking`, `transition_booking`, `move_booking`, `confirm_late_payment` | `bookings`, `booking_resource_allocations`, `booking_items`, `booking_status_history` | `bookings.*` | `booking-engine` (29), `booking-race`, e2e `bookings-api` | **Partial** — no staff UI | 02 engine / 03 UI |
| Full Dome ↔ pitch conflict at DB level | — | exclusion constraint on per-unit allocations + advisory locks (D-002, D-038) | `booking_resource_allocations` | — | race + overlap tests | Implemented (mechanism) · **Blocked B-02** (real mapping unconfirmed; demo layout only) | 02 |
| Maintenance blocks | **API only** `POST /api/v1/blocks` | `create_booking(kind='maintenance')` | `bookings` | `operations.blocks` | `booking-engine` | Partial — no UI | 03 |
| Recurring bookings (preview + create) | **API only** | `preview_recurring`, `create_recurring` | `recurring_bookings` | `bookings.recurring` | `booking-engine` | Partial — no UI | 03 |
| **Booking calendar (day/week, resource columns, drawer, quick-book)** | `/app/calendar` | engine (read via `get_availability`, write via `/api/v1/bookings*`) | existing | `bookings.read` / `.create` / `.modify` / `.cancel` | unit `booking-calendar` (16), db `booking-calendar` (10), rendered QA | **Implemented on DEMO layout** (module 01, D-046) · search → module 08 CRM · production blocked by B-02 | 03 (B) |
| Bulk bookings | — | — | — | — | — | Planned | 03 |
| Reception check-in (incl. QR) | — | `transition_booking → checked_in` exists | `bookings` | `bookings.modify` | engine only | Partial (state only) | 03 |
| Booking ↔ customer link | — | — | needs `customers`, `bookings.customer_id` (D-040) | — | — | Planned | 03 |
| Holds sweep (pg_cron) | — | hold expiry enforced in queries | — | — | engine | Implemented (expiry by predicate) | 02 |

## 4. Sports & events (Phase 06; academies Phase 03)

| Feature | Status | Notes / dependencies |
|---|---|---|
| **Academy directory, contacts, verification sources, profiles** (`/app/academies`, `/directory`, `/contacts`, `/[id]`, `/new`, `/[id]/edit`; `GET/POST /api/v1/academies`, `GET/PATCH /api/v1/academies/:id`, `GET /api/v1/academies/export`) | **Implemented** (D-045, migration 0900) | DB tests 10 (`academies.test.ts`), unit 12; research import idempotent; R1 (demo org only) |
| Academy contracts, versions, pricing snapshots, approval lifecycle | Planned (Academy batch B) | Gated on Phase 02 sign-off (B-02) |
| Recurring academy bookings, academy calendar, conflict preview | **Implemented (D-048)** — contract slots → `allocate_academy_contract` / `preview_academy_allocation` over `create_booking_core`; camps via `schedule_academy_camp`; pages contracts, recurring, schedules, coaches, camps, performance, settings | Billing (Phase 04) and communications (provider) still gated |
| Academy billing, statements, balances | Planned (Phase 04, Academy batch C) | B-04, B-07 |
| Academy portal, academy ↔ affiliate link, camps, AI academy reports | Planned (Academy batch D) | Phases 06–10 |
| Football games (per-player places), organizer management, capacity, waiting list, QR check-in, profitability | **Implemented (R1, D-050/D-051)** except profitability — organizer portal with staff-approved requests, capacity + waitlist, QR tickets + camera check-in | Profitability needs payments (04) |
| Tournaments, leagues, teams & players | **Implemented (R1, D-050/D-051)** — leagues, knockouts, group stage + knockout, match events, top scorers/assists/cards | Player profiles across teams: Planned |
| Academies (contracts, schedules → recurring bookings, attendance) | Planned (03, batch C) | `booking.kind='academy'` already exists in the engine |
| Events & parties (packages, tickets) | **Implemented (R1, D-050)** — `/app/events`, `/app/ticketing`, `/app/parties`; ticket issuance + door check-in | Paid sales / online tickets need Phase 04 payments + portal |

## 5. Customers (Phase 03; loyalty Phase 10)

| Feature | Status | Notes |
|---|---|---|
| Customer CRM (profiles, contacts, notes, tags, consents) | **Partial (R1, D-052)** — profiles, notes, marketing consent, history by phone | Tags, segments, bookings linked by id: Planned (03) |
| Guardians / minors | **Implemented (R1, D-053)** — guardian ↔ child links, pick-up flag, `/app/guardians` | Guardian portal access (customer portal) |
| Memberships, packages | **Implemented (R1, D-052/D-053)** — plans/perks, digital + NFC cards, member desk, packages with redemptions, member-only games | Discounts (04), Wallet passes (accounts + authorization), booking-window perk enforcement |
| Customer credits / wallet | Planned (03 stub, 04 ledger) | D-017 |
| Loyalty | Planned (10) | |

## 6. Finance (Phase 04, batch D)

| Feature | Status | Blockers |
|---|---|---|
| Ledger, invoices, credit notes, VAT, document sequences | Planned | **B-07** accountant review (VAT, revenue recognition) |
| Payments, gateway adapter, webhooks (idempotent) | Planned | **B-04 / D-010** payment provider |
| Refunds & approvals | Planned | B-07 |
| POS, cash sessions | Planned | |
| Inventory, rentals, add-ons (consumable / reusable rental / service), stock movements, low-stock alerts | Planned | needs B-01 (Playo add-on screenshot) to confirm fields; screenshot values are never production data |
| Expenses, reconciliation, financial reports | Planned | |
| `lib/money` (bigint fils, VAT helpers, allocation) | Implemented (library only) | — |

## 7. Affiliates & partners (Phase 08 → executed as batch E)

| Feature | Status | Notes |
|---|---|---|
| Affiliate domain (applications, agreements, links/QR, clicks, attribution, versioned commission rules, commissions state machine, adjustments, payout requests/payouts/items, statements, exports) | **Planned — specified** | `docs/AFFILIATE_COMMISSION_SPEC.md` (spec + migration plan, D-043). No migration yet: depends on Phase 04 payments/refunds for the eligible revenue base |
| Affiliate portal (separate, own-data only) | Planned | role `affiliate` exists with no grants; RLS design in spec §7 |
| Partners, offers, vouchers, redemptions, settlements (ENTERTAINER, Playo L0 manual) | Planned (08, batch G) | **B-05**: no verified API access / contract for ENTERTAINER or Playo → manual flows only; no invented endpoints. `bookings.channel` already includes `partner`, `playo` and `external_ref` uniqueness |

## 8. Marketing & communications (Phases 07, 10)

| Feature | Status | Notes |
|---|---|---|
| Gmail inbox, WhatsApp Business, Resend, unified inbox | Planned (07, batch H) | OAuth + Vault credential storage (INTEGRATIONS.md); credentials never reach the browser |
| Campaigns, promotions, coupons, automations, retention | Planned (10, batch I) | consent-gated (`customer_consents`) |

## 9. Administration & integrations

| Feature | Status | Notes |
|---|---|---|
| Integrations workspace (status, auth method, scopes, last sync, errors, webhook health) | Planned (07) | tables `integration_connections`, `integration_credentials`, `webhook_events` specified |
| Reporting | Planned (09) | |
| Staff, audit | Implemented | §1 |

## 10. Mandatory acceptance tests from the brief — current coverage

| Test | Covered today? | Where / when |
|---|---|---|
| Owner access to every implemented module | ✔ (nav + pages) | unit `navigation`, DB `permission-matrix`, e2e auth-flow |
| Receptionist restrictions | ✔ | unit `navigation`, e2e (refused on /staff, /audit), DB matrix |
| Accountant permissions | ✔ for Phase 01–02 permissions | DB matrix |
| Cross-organization isolation | ✔ | `tenant-isolation` |
| Booking concurrency | ✔ | `booking-race` (240 attempts) |
| Full Dome resource conflicts | ✔ mechanism (demo layout) | engine overlap tests · real layout B-02 |
| Arabic RTL, responsive | ✔ shell + pages (e2e/axe recorded); overview screenshots 2026-11-29 | e2e |
| Audit trail integrity | ✔ | `audit-and-invitations` |
| Production vs demo separation | ✔ for orgs/resources (`is_demo`), UI banners | `catalog`, overview banner |
| Affiliate data isolation, duplicate commission prevention, refund reversals, payout reconciliation | ✗ | batch E (spec §9 lists the tests) |
| Game capacity concurrency | ✗ | batch F |
| Duplicate payment webhook handling | ✗ | batch D |
| Inventory concurrency | ✗ | batch D |
| OAuth credential protection | ✗ | batch H |
| Overview metric queries against seeded data | ✗ | **next batch** (DB test for `getOverviewMetrics`) |
