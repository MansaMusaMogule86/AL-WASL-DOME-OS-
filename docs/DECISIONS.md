# Architecture Decision Log (single source of truth)

Status values: `PROPOSED` (needs approval) · `ACCEPTED` · `SUPERSEDED` · `VERIFIED` (accepted + evidence).
Changing a decision requires a new entry that supersedes the old one.

| ID | Decision | Status |
|---|---|---|
| D-001 | Modular monolith, single Next.js app | ACCEPTED (2026-11-28, client "Go") |
| D-002 | Physical-unit occupancy model with GiST exclusion constraint | VERIFIED by Phase 00 spike only — implemented in Phase 02 |
| D-003 | PostgreSQL is the sole availability authority; Redis for rate limiting only | ACCEPTED (2026-11-28, client "Go") |
| D-004 | Drizzle + RLS via transaction-scoped role & claims (`withRls`) | VERIFIED (Phase 00 spike + 75 Phase 01 DB tests) |
| D-005 | Money as bigint minor units; integer-only arithmetic | ACCEPTED (2026-11-28, client "Go") |
| D-006 | Append-only double-entry ledger; immutable issued documents | ACCEPTED (2026-11-28, client "Go") |
| D-007 | Pin drizzle-orm 0.45.x (not 1.0 RC) | ACCEPTED (2026-11-28, client "Go") |
| D-008 | TypeScript version chosen by Phase 01 compatibility matrix (7.0.x preferred, 6.0.x fallback) | VERIFIED — TypeScript 6.0.3 (see below) |
| D-009 | Defer Trigger.dev to Phase 07; outbox + pg_cron/Vercel Cron until then | ACCEPTED (2026-11-28, client "Go") |
| D-010 | One payment provider at launch behind `PaymentProvider` adapter; Tap vs Stripe chosen by merchant evaluation | **NEEDS CLIENT DECISION** |
| D-011 | LLM behind `LlmProvider` adapter; OpenAI per baseline; tool-only, no SQL | ACCEPTED (2026-11-28, client "Go"); provider + "read-only" superseded by D-062 / D-063 (OpenRouter) |
| D-012 | Multi-tenant schema, single-tenant operation (Track A) | ACCEPTED (2026-11-28, client "Go") |
| D-013 | Holds are bookings in status `held` (no separate `booking_holds` table) | VERIFIED by Phase 00 spike only — implemented in Phase 02 |
| D-014 | Maintenance/facility blocks occupy units through the same allocation table | ACCEPTED (2026-11-28, client "Go") |
| D-015 | Brand colors/fonts provisional until official assets supplied | **NEEDS CLIENT INPUT** |
| D-016 | Hosting/data region selection | **NEEDS CLIENT + LEGAL INPUT** |
| D-017 | Customer stored value (wallet/credits) modelled as a liability ledger account | ACCEPTED (2026-11-28, client "Go") |
| D-018 | Supabase Vault for integration credentials; `integration_credentials` stores only Vault references | ACCEPTED (2026-11-28, client "Go") |
| D-019 | Application tables in schema `app` (not exposed by the Supabase Data API) | VERIFIED (catalog test) |
| D-020 | `app_server` login role: NOINHERIT, no table privileges — fails closed without withRls | VERIFIED (fail-closed tests) |
| D-021 | `organization_invitations` table (token hash only) added to the Phase 00 entity list | VERIFIED (invitation tests) |
| D-022 | Phase 01 permission interpretation: roles.manage + organization.ownership owner-only | ACCEPTED |
| D-023 | DB tests run on plain PostgreSQL with a TEST-ONLY Supabase shim; CI also runs them on real Supabase | ACCEPTED |
| D-024 | shadcn-style components hand-authored on `radix-ui` (shadcn registry blocked from build env) | ACCEPTED |
| D-025 | Cache Components disabled; strict nonce-based CSP on every page | VERIFIED (E2E: 13/13 scripts nonce'd, 0 CSP violations) |
| D-026 | Locale negotiation in our own `proxy.ts`; next-intl used for messages only | VERIFIED (E2E) |
| D-027 | Supabase CLI pinned to 2.122.1 (3.x major too new; ≥14-day release-age policy) | ACCEPTED |
| D-028 | Migrations live in `supabase/migrations` (CLI-compatible), not `src/db/migrations` | ACCEPTED |
| D-029 | Sentry optional; explicit minimal `dataCollection` (no cookies, bodies, query, user info) | VERIFIED (unit test) |
| D-030 | Not using experimental `forbidden()`; authorize() redirects to `/app/forbidden` | ACCEPTED |
| D-031 | Dependencies added only when used: RHF, TanStack Table, drizzle-kit, Recharts deferred to the phase that needs them | ACCEPTED |
| D-032 | Quality gate = `pnpm verify` (local, free) instead of paid hosted CI; GitHub workflow manual-only | ACCEPTED (client: no paid GitHub) |
| D-033 | postgres.js `max_pipeline: 1` + Supavisor password-cache handling for transaction-mode pooling | VERIFIED (77/77 via real pooler) |
| D-034 | Phase 02 engine built before B-02; facility layouts are DATA (`pnpm facilities:import`); Phase 02 gate still requires the confirmed layout | ACCEPTED (client: "next") |
| D-035 | Phase 02 permission grants (receptionist: read/create/modify/cancel; operations: facilities + blocks; recurring/override: owner, manager) | ACCEPTED |
| D-036 | Recurring series materialised in full, ≤ 26 weeks; all-or-nothing unless skipConflicts | VERIFIED (tests) |
| D-037 | Late payment: `confirm_late_payment` returns `confirmed` / `slot_unavailable` (never raises on conflict) | VERIFIED (tests) |
| D-038 | Per-unit transaction advisory locks (unit-id order) before allocation — removes exclusion-constraint deadlocks | VERIFIED (race: 0 deadlocks in 1 200+ attempts) |
| D-039 | Engine errors as custom SQLSTATEs (AWxxx) mapped to API problem codes in one module | ACCEPTED |
| D-040 | Bookings carry contact name/phone until the customer CRM (Phase 03) adds `customer_id` | ACCEPTED |

---

### D-001 Modular monolith
**Context:** single client, small team, high integrity needs. **Decision:** one Next.js app, domain modules with
public `index.ts`, one Postgres. **Alternatives:** microservices (rejected: operational cost, distributed
transactions across booking/payment); Turborepo packages (deferred until Track B). **Consequence:** transactional
consistency between booking, order and ledger in one DB transaction.

### D-002 Physical-unit occupancy + exclusion constraint
**Context:** full dome may share ground with the three 6-a-side pitches. **Decision:** customers book
`facility_resources`; each resource maps to one or more `physical_units`; a booking inserts one
`booking_resource_allocations` row per unit; `EXCLUDE USING gist (physical_unit_id WITH =, period WITH &&) WHERE (active)`
makes overlap impossible. **Evidence:** `docs/spikes/phase-00` — 14/14 functional checks and 480 concurrent
attempts with zero overlaps. **Alternative rejected:** application-level check + `SELECT … FOR UPDATE` (race-prone,
needs perfect discipline in every code path).
**Caveat:** mapping Full Dome → 3 pitches is **not activated** until the physical layout is confirmed (B-02).

### D-003 Availability authority
Redis may cache public availability views for ≤30 s, but every booking attempt is decided by the DB constraint.

### D-004 Drizzle + RLS
**Context:** Drizzle connects with a privileged role → RLS bypassed. **Decision:** request-scoped DB work runs in
`withRls(actor, fn)`: `BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '<verified claims>'; …; COMMIT`.
Claims come only from a server-verified Supabase session (never client input). Helpers use
`nullif(current_setting('request.jwt.claims', true), '')` — spike found that a reset GUC returns `''`, which a naive
cast turns into an error. **Evidence:** spike R1–R4. **Note:** must be validated against Supabase's pooler
(transaction mode) in Phase 01 — `SET LOCAL` is transaction-scoped so it is pooler-safe in principle.

### D-005 Money
`bigint` fils; `currency char(3) default 'AED'`; JS uses `bigint`/integer helpers; VAT rounding rule to be
confirmed by accountant (A-07). Display via `Intl.NumberFormat`.

### D-006 Ledger
Every financial event posts a balanced `journal_entry` (Σdebits = Σcredits, enforced by deferred constraint trigger).
Issued invoices/receipts/credit notes are immutable (trigger rejects UPDATE of financial columns once `issued`).
Corrections = reversing entries / credit notes.

### D-007 Drizzle version
`latest` = 0.45.4; 1.0.0 is `rc`. Production must not start on an RC ORM. Re-evaluate at 1.0 GA.

### D-008 TypeScript
Registry latest 7.0.2 (native). Phase 01 runs install/build/lint/typecheck/test; result recorded here.

### D-009 Background jobs
Until Phase 07: `outbox_events` + Vercel Cron (dispatcher every minute) + `pg_cron` (hold sweep, scheduled reports).
Trigger.dev adopted when durable multi-step workflows arrive. Saves a vendor and secrets for 6 phases.

### D-010 Payment provider — client decision required
Inputs needed: existing merchant accounts, settlement currency/bank, fees quoted to Al Wasl, Apple Pay/Google Pay
needs, refund API support, payout timing, PCI SAQ level (hosted checkout preferred → SAQ A). Recommendation:
**hosted checkout / redirect flow from whichever provider Al Wasl already holds a merchant account with**.

### D-011 LLM
OpenAI per baseline, behind adapter. The model may only call registered read-only report tools with Zod-validated
arguments; every call logged to `ai_tool_executions`. No free-form SQL, no write tools in Phase 09.

### D-012 Tenancy
Single organization (Al Wasl Dome) in production; schema and RLS fully multi-tenant from day one.

### D-013 Holds
A hold is a `bookings` row with `status='held'` and `hold_expires_at`; its allocations are `active`.
Expired holds are deactivated lazily inside the next conflicting booking transaction **and** by a pg_cron sweep.

### D-014 Blocks
`bookings.kind ∈ {customer, maintenance, academy, event, internal, external_channel}` — maintenance blocks and
external (e.g. Playo) reservations use the same allocation path, so they conflict with customer bookings automatically.

### D-015 Branding
Proposed: yellow #F5D900, black #101010, white #FFFFFF, gray #8C929B. Provisional until official logo/brand guide supplied
and usage authorized.

### D-016 Region
Supabase/Vercel region and UAE data-protection requirements (PDPL; sector rules) need legal review before production data is stored.

### D-017 Wallet
Customer credits/recharges are deferred revenue (liability), not revenue at top-up. Accountant to confirm treatment.

### D-018 Credentials
OAuth refresh tokens and API keys stored in Supabase Vault (encrypted); tables hold only `vault_secret_id`.

---

## Phase 01 decisions (2026-11-28)

Approval: the client replied "Go" to the Phase 00 report; decisions marked PROPOSED are recorded as ACCEPTED.
D-010 (payment provider), D-015 (brand assets) and D-016 (hosting region / PDPL) remain **open** — Phase 01 does not depend on them.

### D-008 TypeScript — VERIFIED: 6.0.3
Compatibility matrix on the scaffold (Next 16.4.6): TS 5.9.3 build/tsc/eslint ✔; TS 6.0.3 ✔ ✔ ✔; TS 7.0.2 build ✔ tsc ✔ **eslint ✘**
("typescript-eslint does not support TS 7.0"; its peer range is `typescript >=4.8.4 <6.1.0`). Pinned `typescript@6.0.3`.
Revisit when typescript-eslint supports 7.x.

### D-019 `app` schema
Supabase exposes `public` through its Data API, so a user JWT could query tables directly and bypass server-side
business checks. Application tables live in `app`; security helpers in `app_private`. `supabase/config.toml`
`[api].schemas` does not include them (asserted by `tests/db/catalog.test.ts`).

### D-020 `app_server` role
The Next.js server connects as `app_server` (NOINHERIT, member of `authenticated`, zero table grants). Every query must run
inside `withRls()` (`SET LOCAL ROLE authenticated` + verified claims). A forgotten `withRls()` raises
`permission denied` instead of silently bypassing RLS. LOGIN/password are set by an operator, never in migrations.

### D-021 Invitations
Invitees may not have an account. `organization_invitations` stores email, role, SHA-256 of a 256-bit token, expiry ≤ 14 days
(policy), accepted/revoked state. `app.accept_invitation(token)` (SECURITY DEFINER) requires the caller's verified email to match.
Invitation details are not shown before authentication.

### D-022 Permission interpretation
PERMISSION_MATRIX lists "staff.manage / roles.manage: manager F²". Phase 01 grants managers `staff.manage` but not
`roles.manage` (custom roles are a Track B feature) and adds `organization.ownership` (owner-only) so the database can enforce
"managers cannot grant or revoke owner". MFA (aal2) is required by the **database** for every staff permission.

### D-023 Test strategy without Docker
Docker Hub (429) and public.ecr.aws ("data limit exceeded") were unreachable from the build environment, and running a
downloaded Supabase Auth binary locally was not permitted. DB tests therefore run on plain PostgreSQL 16 with
`tests/db/supabase-shim.sql` (roles, `auth.users`, `extensions`) — TEST-ONLY. The CI job `supabase` applies the same migrations
to a real local Supabase stack and runs the DB suite there without the shim, plus the full MFA E2E journey.

### D-024 UI components
ui.shadcn.com was blocked by the network proxy. Components follow the shadcn model (source in repo, Radix primitives,
`cva` variants) and were written by hand: `src/components/ui/*`.

### D-025 Cache Components off, nonce CSP on
Next 16 docs: nonce-based CSP requires dynamic rendering and is incompatible with Partial Prerendering (the static shell's
scripts cannot carry a per-request nonce). For a staff system handling personal and financial data, strict script CSP wins:
`cacheComponents: false`, `script-src 'self' 'nonce-…' 'strict-dynamic'`. `style-src` keeps `'unsafe-inline'` because Radix
positions overlays with inline style attributes (low risk vs. script injection). Revisit for the public site in Phase 05
(options: SRI hashes, separate static marketing deployment).

### D-026 Locale proxy
next-intl's middleware issues its own `NextResponse.next()`; to guarantee the nonce/CSP request headers reach rendering, locale
negotiation (cookie → Accept-Language → `en`) is a 30-line function in `src/i18n/config.ts` used by `src/proxy.ts`.
next-intl still provides messages and ICU formatting (Arabic plural forms) via `next/root-params`.

### D-027 Supabase CLI 2.122.1
3.4.0 was 4 days old (violates the ≥14-day release-age policy) and 3.x is a new major (3.0.0 on 2026-11-02).
2.122.1 is the latest mature 2.x line.

### D-029 Sentry data collection
Sentry 11 defaults collect cookies, all headers and request bodies (would capture session cookies and sign-in passwords).
`src/lib/observability/sentry-options.ts` disables cookies, bodies, query strings and user info; only `user-agent` and
`x-request-id` headers. Session replay disabled. Sentry is a no-op unless a DSN is configured.

### D-031 Dependency discipline
Removed unused `react-hook-form`, `@hookform/resolvers`, `@tanstack/react-table`, `drizzle-kit`. Phase 01 forms use React 19
`useActionState` with server-side Zod validation. Each library returns in the phase that needs it. pnpm `minimumReleaseAge`
(14 days) enforces the version policy at install time.

### D-032 Local verification gate instead of paid CI (2026-11-28)
**Context:** GitHub Actions jobs on this private repository are never assigned a runner (account-level; billing). The client
declined paying for GitHub. **Decision:** `scripts/verify.sh` (`pnpm verify`) runs every check of `.github/workflows/ci.yml`
locally, including a real Supabase stack (Docker, images from docker.io), DB tests direct and through the Supavisor pooler,
demo seed, the full MFA E2E journey and gitleaks. It writes `docs/verification/LAST_RUN.md` (commit, date, per-step result).
**Rules:** a phase gate requires a committed `LAST_RUN.md` showing PASS for the commit being signed off; `pnpm verify --quick`
before every push. The workflow is kept as `workflow_dispatch` only (usable for free if the repository is made public).
**Trade-off:** no automatic enforcement on push or protection against an unverified merge — discipline replaces
automation. Mitigation options at zero cost: make the repository public (free Actions — a confidentiality decision for the
client), or a self-hosted GitHub runner on a machine Al Wasl/Mansas Moguls already owns.

### D-033 Pooler compatibility (2026-11-28)
Verified against Supabase's Supavisor 2.9.13 in **transaction mode**:
1. **Pipelining bug:** with postgres.js default pipelining, plain (non-transaction) queries hang once concurrency exceeds the
   pool size (3 connections: ×3 OK, ×6/×30/×100 hung; direct connection fine; transactions fine at any concurrency).
   With `max_pipeline: 1` all pass up to ×300. → `src/db/client.ts` sets `prepare: false, max_pipeline: 1`.
2. **Identity isolation:** 200 interleaved `withRls` transactions for 20 users over 3 pooled connections — every
   transaction saw only its own identity and rows; no role/claims remained on connections afterwards; every transaction
   asserted to arrive from the pooler's address (`tests/db/pooling.test.ts`).
3. **Password rotation:** Supavisor caches the password verifier. After `ALTER ROLE app_server PASSWORD …` the new password
   is rejected until the pooler refreshes (local: container restart). → Rotation runbook in SECURITY.md §14.

---

## Phase 02 decisions (2026-11-29)

### D-034 Build the engine before the layout is confirmed
**Context:** the client asked to proceed ("next") while B-02 (does the Full Dome occupy the three indoor pitches, outdoor
count, party-area sharing) is unanswered. **Decision:** nothing about Al Wasl's layout is in code. Units, resources,
mappings, hours and prices are rows, loaded from a validated JSON file by `pnpm facilities:import`
(`src/modules/facilities/config.ts`). Real imports require `confirmedBy` + `confirmedOn` and explicit prices (nulls rejected).
A template with the *reported* layout is in `docs/templates/facility-config.al-wasl.UNCONFIRMED.json` (Full Dome `inactive`).
Demo data uses the reported layout with prices labelled "DEMO … (not a real price)". **The Phase 02 gate keeps the
roadmap's criterion "client confirms facility configuration"** — the phase cannot be signed off without it.

### D-035 Phase 02 grants
Matrix rows "bookings.create/modify/cancel" → owner, manager, receptionist; "operations.blocks" → owner, manager, operations
(operations creates maintenance blocks, not customer bookings — matrix note 5); "facilities.manage" → owner, manager,
operations; "pricing.manage" → owner, manager; "bookings.recurring" and "bookings.override" (past-dated corrections,
late-payment reactivation) → owner, manager only (no matrix row existed; least privilege). "bookings.read" → every staff role.

### D-036 Recurring series
Occurrences are created as ordinary bookings when the series is created (each passes the exclusion constraint). Maximum span
26 weeks (DB check). Preview runs the real booking function for each occurrence inside a rolled-back sub-transaction, so it
can never disagree with creation. Default all-or-nothing; `skipConflicts` books the rest and reports counts.

### D-037 Late payment
A payment confirmed after its hold expired calls `app.confirm_late_payment`. If the ground is still free the allocations are
re-activated and the booking confirmed; if not, it returns `slot_unavailable` without raising, so the Phase 04 payment flow
records the payment and starts a refund. Requires `bookings.override` and a reason (audited).

### D-038 Deadlock-free allocation
The race test (240 concurrent attempts) produced `40P01` deadlocks: PostgreSQL exclusion constraints let two transactions
insert conflicting rows and then wait on each other. Ordering inserts alone was not enough. `create_booking_core` and
`confirm_late_payment` now take `pg_advisory_xact_lock` on each physical unit of the resource, in unit-id order, before
inserting allocations. Same-ground writers queue for milliseconds and the loser gets a clean `23P01`; different units do
not contend. Verified: 5 consecutive race runs (1 200 attempts) and the gate run — 0 deadlocks, 0 overlaps. The API also
retries once on `40001`/`40P01` as defence in depth.

### D-039 Error codes
`AW010`–`AW031` (see migration 0800 header) + standard `23P01`/`42501`; `src/modules/bookings/errors.ts` maps them to
RFC 9457 problem codes. Raw database messages are never returned.

### D-040 Customer link
Phase 02 bookings store `contact_name`/`contact_phone`. Phase 03 adds `customers` and `bookings.customer_id`
(nullable for maintenance/internal kinds) via migration — no rebuild.

### D-041 Navigation registry with honest roadmap entries (2026-11-29)
**Context:** the owner asked for a full, sectioned owner navigation (command center → administration) while most modules
do not exist. **Decision:** `src/components/dashboard/nav.ts` is the single registry. `live` items link to an existing page
and require a seeded permission. `planned` items have no path (type-enforced), show their roadmap phase ("P04"), are never
clickable, and are visible only with `organization.ownership` — their permissions do not exist yet, so no other role can
be "authorized" for them. Sections are native `<details>`; sections with a live module start open. Unit tests assert that
every live path has a `page.tsx`, planned items have no path, and per-role visibility.

### D-042 Owner overview metrics (2026-11-29)
**Decision:** the overview shows only metrics computable from implemented tables, read as the user under RLS
(`src/modules/dashboard/server/metrics.ts`): bookings today / this month (active statuses, maintenance excluded), booked
value (agreed prices of confirmed bookings — explicitly **not** payments or revenue), utilization today (booked minutes ÷
scheduled slot minutes from `get_availability`), live facility status (allocation overlapping now, open-now from the
engine's slots), upcoming bookings, booking sources, management alerts. Every finance/affiliate/partner/games metric is
rendered as "—" with its phase, never 0. DEMO organizations get a banner. Definitions are printed on each tile.

### D-043 Execution order and affiliate domain (2026-11-29)
**Context:** owner brief "Master Implementation Correction" (batches A–J). **Decision:** phase numbers and gates stay; the
roadmap gains an execution-order table. The affiliate & commission engine (Phase 08) is pulled forward to batch E (after
finance, before games) and specified now in `AFFILIATE_COMMISSION_SPEC.md` (entities reconciled with DATABASE_SCHEMA:
`commission_rule_versions` and `payout_items` added, `affiliate_audit_events` folded into `audit_logs`). No migration until
Phase 04 provides payments/refunds — the eligible base must come from collected money, not booking prices.
The booking calendar remains Phase 03 and is **not started**: CLAUDE.md forbids Phase 03 before Phase 02 sign-off (B-02).
_Superseded 2026-11-29 by D-046 (owner-authorized exception: calendar on the DEMO layout)._
Phase 05 (public website) is not in the brief's sequence; placement is an open owner decision.

### D-044 Brand assets (2026-11-29)
**Context:** the developer supplied the Al Wasl crest and derived files in `public/branding/` (replacing short-lived
provisional placeholders). **Decision:** one `Brand` component (`src/components/shared/brand.tsx`) renders crest +
"Al Wasl Dome" + "Sports management" in the sidebar (44 px; 36 px collapsed), auth layout (sign-in, MFA, reset, update
password, invitation, no-access) and the public home page. The crest is `alt=""` because the name is rendered as text. Tenant
name and the DEMO badge stay in the top bar, separate from the brand. Icons use Next.js file conventions only, so there is
no `public/` duplicate to conflict: `src/app/favicon.ico` (16/32/48 from the crest), `src/app/apple-icon.png` (180, crest on
brand yellow), `src/app/manifest.ts` (`icon-192.png`, `icon-512.png`). Open Graph (`og-image.png`) on the home and auth pages;
absolute URLs via `metadataBase` = `NEXT_PUBLIC_SITE_URL` (optional). Files were resized with sharp/lanczos3 to exact sizes:
icons 192/512, OG 1200×630 (from 1731×909, same ratio). `al-wasl-logo-white.png` and `al-wasl-logo-horizontal.png` are not
used: both have visible background-removal damage. Written authorization to use the crest is still required before launch (B-03).

### D-045 Academy module — batch A (directory) ahead of Phase 02 sign-off (2026-11-29)
**Context:** owner brief "Academy CRM, Contract Management and Revenue Intelligence" orders batch A first and says not to
bypass phase gates. **Decision:** batch A (directory, contacts, verification sources, profiles, owner navigation) is built
now because it never touches the booking engine or the unconfirmed facility layout (B-02): it is B2B reference data.
Batches B (contracts, recurring academy bookings, academy calendar) and C (finance) stay gated — B needs Phase 02 sign-off,
C needs Phase 04. Migration 0900 adds `academies`, `academy_contacts`, `academy_verification_sources` (forced RLS,
composite FKs, audit triggers, case-insensitive unique name per org, one primary contact per academy, sources
append-only, checked sources must carry a date). Brief entities **not** created yet, by design: contracts/versions/
resources/pricing, schedules/exceptions/sessions (batch B → reuse `recurring_bookings`/`bookings` kind `academy`, no second
availability system), invoice links (Phase 04 → `invoices.academy_id`), affiliate links (Phase 08), portal members
(→ existing `organization_members` with role `academy_rep` + an academy link), notes/tasks/status history (→ `audit_logs`
until the communications phase), documents (Storage, batch B), camps (Phase 06 events). `advertised_*` columns record what an
academy publishes to consumers and are never rental terms. Permissions: `academies.read` (all staff roles; marketing per
brief §18), `academies.manage` (owner, manager), `academies.export` (owner only, audited as `academies.exported`; CSV cells
guarded against formula injection). Research data lives in `docs/research/academies.preliminary.json` with dated sources
(official sites checked 2026-11-29) and loads idempotently via `pnpm academies:import`; it never creates contracts,
reservations or invoices, and rows inherit the organization's `is_demo`.
Implementation note: Drizzle `sql` expands JS arrays to "($1,$2)", not arrays — array columns go through
`src/lib/pg-array.ts` literals (found by a live API check; covered by unit + DB tests).

### D-046 Booking calendar (implementation module 01) ahead of Phase 02 sign-off (2026-11-29)
**Context:** the implementation library (`docs/implementation/`, module 01) asks for the dedicated reception booking
calendar on the authorized DEMO layout. CLAUDE.md allowed one Phase 03 exception (academy directory, D-045) and D-043 kept
the calendar gated on B-02. The owner explicitly authorized this exception on 2026-11-29. **Decision:** the booking calendar
(roadmap batch B, first half) is built now against the DEMO facility layout. It is a **read model + staff UI over the existing
engine only**: no migration, no new table, no second availability engine. Reads go through `listResources`,
`get_availability` and `listBookings` as the current user (RLS); writes go through the existing `/api/v1/bookings`,
`/api/v1/bookings/{id}/transition` routes and therefore `app.create_booking` / `app.transition_booking`. B-02 still blocks
Phase 02 sign-off and any production use; customer CRM (the other half of batch B) and academy batch B stay gated.
**Shape:** `/[locale]/app/calendar` (`bookings.read`). Day view = time rows × one column per active resource (single-unit
resources before combined ones, facility order from data); week view = 7 day columns for one resource. Rows are minutes from
the business-day start (Asia/Dubai) at the smallest slot length shown, so 30- and 60-minute resources share one grid and a
60-minute slot spans two rows; only engine slot starts are clickable, and the duration picker offers only slot multiples
within min/max whose slots are all available (advisory; the engine re-checks). "Booked" slots without an own booking are
explained via shared physical units ("Blocked · Pitch 1" on the Full Dome and vice versa). Expired holds and cancelled/expired
bookings are not drawn (same predicate as the engine). Date, view, facility and status filter live in the URL. Status filter
dims non-matching bookings instead of removing them, so the grid never reflows. Booking creation uses one idempotency key
per draft (double submit cannot double-book); errors show translated messages keyed by the API problem `code`, never server
text. Data refreshes every 60 s unless a dialog is open. Pure logic in `src/modules/bookings/calendar.ts` (unit-tested);
loader `src/modules/bookings/server/calendar.ts`. The overview preview now links to the full calendar; its default booking
kind was the invalid `private` (every default create returned 422) and is now `customer`.

### D-047 No public landing page; authentication is the entry (2026-11-29)
**Context:** owner brief "Remove Landing Page and Unify Authentication Entry": Al Wasl Dome OS is a private CRM, not a
marketing site. **Decision:** `/{locale}` renders nothing; it calls `requireStaff()` and redirects — visitors to
`/{locale}/sign-in`, MFA-pending users to `/{locale}/mfa`, non-staff to `/{locale}/no-access`, authenticated staff to
`/{locale}/app`. `/` keeps its locale negotiation in `src/proxy.ts`. No target redirects back to `/{locale}`, so no loop.
The proxy's "home stays reachable without env" exception was removed (only `/setup` is). All auth pages share one centred
single-column layout with `/branding/og-image.png` above the card (supersedes the split screen); the dashboard hero keeps
`/branding/facilities/al-wasl-dome-interior.webp`. Guarded by `tests/unit/branding.test.ts` and `tests/e2e/public.spec.ts`.


### D-048 Academy operational set ahead of Phase 02 sign-off (2026-11-29)
**Context:** owner instruction "finish the academy sub-categories"; asked explicitly, the owner authorized the operational
set (not finance, not communications) on 2026-11-29. **Decision:** build, on the DEMO layout, academy contracts (terms,
versions, approval workflow — **no invoices, no money posting**; rates are optional recorded terms, never assumed),
contract allocation (weekly slots → recurring series through `create_booking_core`, linked by
`recurring_bookings.academy_contract_id`; holiday dates skipped; no second availability engine), training schedules
(read model over those bookings; advertised schedules stay separate evidence), coaches & representatives (the existing
`academy_contacts` — external people, never CRM users), camps (scheduling and capacity only; no registration or charging),
performance (sessions, hours, cancellations/no-shows; financial metrics shown as pending Phase 04) and settings
(`academy_settings`). Migration 1200. Approval needs `organization.ownership` unless settings allow managers; all other
writes need `academies.manage`, allocation also `bookings.recurring`. B-02 still blocks production use; invoices,
payments, balances (Phase 04, B-04/B-07) and communications (provider authorization) remain gated.

### D-049 In-app notification centre ahead of Phase 07 (2026-11-29)
**Context:** owner instruction "build the notifications option fully" (2026-11-29). Notifications were a planned Phase 07
item; Phase 02 is not signed off (B-02). As with D-046/D-048 the owner authorized this as an exception. External
channels (email, WhatsApp, push) need a provider decision and written authorization (rule 13, INTEGRATIONS.md) and are
**not** built: the preferences screen shows them as "Not connected" rather than as working switches.
**Decision:** an in-app notification centre (migration 1400):
- `notifications` (recipient, category, kind, severity, `params` jsonb, link, `read_at`, `is_demo`) and
  `notification_preferences` (per user, organization, category; channel `in_app` only — absent row = enabled).
- **Source = `audit_logs`.** One AFTER INSERT trigger (`app_private.notify_from_audit`) derives notifications from the
  audit row written in the same transaction as every privileged change (rule 10). No booking/academy/staff code was
  changed, a rolled-back change can never leave a notification, and fan-out is idempotent per (recipient, audit row, kind).
- Messages are stored as kind + params, never rendered text, so each reader sees them in their own language and in
  Asia/Dubai time. Kinds: booking confirmed / maintenance block / cancelled / no-show; recurring series created /
  cancelled (one per series, not per occurrence); contract approval requested / approved / returned / rejected /
  suspended / ended / terminated; staff member joined / suspended; own role changed.
- Recipients by permission (`bookings.modify`, `bookings.override`, `organization.ownership` (+ `academies.manage` when
  managers may approve), `staff.manage`, or the affected user), active members only, never the actor, minus opt-outs.
- RLS forced: recipients read their own rows (aal2 member) and may update only `read_at`; no INSERT/DELETE for any app
  role. Retention: read rows 90 days, all rows 365 days (`app_private.purge_notifications`, pg_cron daily).
- UI: header bell with unread badge (REST polling every 60 s, on focus and after page actions — Supabase Realtime is not
  in the stack), `/app/notifications` (filters, keyset paging, read/unread, mark all, preferences), nav item "g n".
  REST: `GET /api/v1/notifications`, `POST /api/v1/notifications/read`, `GET|PUT /api/v1/notifications/preferences`.

### D-050 Sports & events section ahead of Phase 02 sign-off (2026-11-29)
**Context:** owner instruction "build the entire sports and events section" (2026-11-29). The seven planned items
(Games, Tournaments, Leagues, Events, Ticketing, Parties, Teams) were Phase 06 (roadmap batch F, "needs B, D"). As with
D-046/D-048/D-049 the owner authorized this as an exception on the DEMO layout.
**Decision:** migration 1500 adds `teams`, `team_members`, `games`, `game_registrations`, `competitions` (one model,
`format ∈ league, knockout` per DATABASE_SCHEMA), `competition_teams`, `matches`, view `competition_standings` (derived,
security_invoker), `events`, `event_resources`, `event_ticket_types`, `event_tickets`, `party_packages`, `parties`;
permissions `sports.read` (OW MG AC RC OP MK AU) and `sports.manage` (OW MG RC OP) from the PERMISSION_MATRIX row.
- **Availability:** every game, match, event space and party is a booking made by `create_booking_core` (kinds `game`,
  `event`); the exclusion constraint stays the only authority (rule 8). Cancelling releases the booking; re-scheduling a
  match books the new slot before releasing the old one.
- **Money:** fees, entry fees, ticket and package prices are recorded terms (bigint fils, nullable) — nothing is collected,
  posted or refunded. Tickets are `not_collected` (priced) or `complimentary` (free) until Phase 04 (rule 6, 9; B-04/B-07).
- **People:** players, holders and hosts are name + phone (as bookings, D-040) until the customer CRM (Phase 03).
- **Rules in SQL:** game capacity with automatic waitlist promotion (row lock per game); round-robin fixtures (circle method,
  optional return legs) and seeded knockout brackets with byes; knockout draws need a penalty winner; a result cannot
  change once the next round is played; ticket issuance limited by type quantity and event capacity (row lock per event);
  one-time check-in codes `TK-XXXXXXXX`; party packages set duration and guest limit. Errors AW050–AW055.
- **Not built:** paid registration / online ticket sales and the organizer & customer portals (need payments and the
  public portal); group-stage formats (`group_knockout`), match events/statistics, player profiles beyond rosters.

### D-051 Sports & events part 2: match statistics, group stage, ticket QR, organizer portal (2026-11-29)
**Context:** owner chose all four remaining sports items (2026-11-29) after D-050. Same owner-authorized exception basis.
**Decision:** migration 1600 and UI:
- **Match events & statistics:** `match_events` (goal, own goal, assist, yellow, red; roster player or free name; minute;
  soft removal — no DELETE grants). A trigger keeps recorded goals ≤ the score and the player in the scoring team; a result
  cannot drop below the recorded goals. View `competition_player_stats` (derived) feeds top scorers, assists and cards.
- **Group stage + knockout:** `competitions.format = group_knockout` (2–8 groups, 1–2 qualify per group). Teams are
  snake-seeded into groups, each group plays a round robin (`matches.stage = group`), the group table is the standings
  view by `group_label`, and `advance_to_knockout` builds a seeded bracket (winners then runners-up, both in group order →
  group mates never meet in round one). Group results lock once the knockout exists. Fixture generation was refactored
  into `build_round_robin` / `build_bracket`; the 1500 tests still pass unchanged.
- **Ticket QR:** printable ticket page with a QR code of the ticket code only (PNG data URL; `qrcode` 1.5.4, exact pin).
  Door scanning uses the browser's BarcodeDetector where available and says so where not (manual code entry stays).
  `Permissions-Policy` now allows `camera=(self)`; every other feature stays disabled.
- **Organizer portal:** non-staff role `organizer` gets `organizer.portal`. Organizers are invited like staff (the
  invitation guard now allows exactly this one non-staff role), sign in without staff access and land on
  `/{locale}/organizer` (own requests, own games, own players' name/phone/status only — PERMISSION_MATRIX note 8). They
  **request** games; staff approve (`decide_game_request` books through `create_game` → engine; a conflict changes
  nothing) or reject with a reason. Organizers can register / check in / side / remove players and open/close
  registration of their own games; cancelling or completing stays with staff. MFA is not required for organizers
  (non-staff, no access to staff data); revisit before production (risk register).
- **Security fix found while testing (pre-existing since Phase 02):** facility, unit, mapping, hours, availability and
  pricing tables were readable by any member (`is_member`). That was equivalent to "staff" while only staff existed;
  organizers are the first non-staff members, so those policies now require `dashboard.access`. Organizers get a
  separate policy for active pitch **names** only. `organization_settings` remains member-readable (no prices/secrets).

### D-052 Customers, memberships, digital and NFC member cards ahead of Phase 02 sign-off (2026-11-30)
**Context:** owner accepted the recommendation (CRM + memberships + digital card + NFC now; Wallet passes and discounts
later) with "Go" on 2026-11-30 — an exception to the Phase 03 gate like D-046/D-048/D-050.
**Decision:** migration 1700:
- `customers` (name, E.164 phone unique per org, email unique per org, birth date, notes, marketing consent with
  timestamp, archive). History is matched **by phone** across bookings, game registrations, parties and event tickets
  (those keep name + phone, D-040) — no back-filling of foreign keys yet.
- `membership_plans` (tiers: monthly/yearly, recorded price, booking window days, free pitch hours and guest passes per
  Dubai calendar month, member-only games, party priority, note, colour). **Discounts are deliberately not a perk** until
  payments exist (Phase 04). Booking-window and member-only-game perks are displayed and recorded, not yet enforced by the
  booking engine.
- `memberships` (customer + plan + dates, digital card number `M-XXXXXXXX`; one active membership per customer per date
  enforced by an exclusion constraint), `membership_cards` (NFC: only a random UID, unique while active, blockable;
  cancelling a membership blocks its cards) and `membership_usage` (perk use, voidable, never deleted).
- Functions: issue/cancel membership, link/block card, balance, use/void perk (row lock per membership — the concurrent
  test grants exactly 1 of 12 simultaneous requests for a 1-hour allowance; without the lock it granted 10), and
  `lookup_member_card` (digital code or NFC UID → member, plan, validity, balance).
- Permissions: `customers.read` (OW MG AC RC OP AU — **not marketing**, which gets segment-level data only per
  PERMISSION_MATRIX note 7), `customers.manage` (OW MG RC), `memberships.manage` (OW MG RC). Rows created in a DEMO
  organization are flagged demo by trigger (rule 12).
- NFC at the desk uses a **USB reader in keyboard mode** (types the UID + Enter) — no browser NFC API; works in any
  browser. A tap is a lookup, not identity proof: the desk tells staff to confirm the person.
- Not built: Apple/Google Wallet passes (need Al Wasl developer/issuer accounts + written authorization), member photos
  (need storage + consent), customer self-service, discounts.

### D-053 Clean-up and the rest of Phase 03 customer scope (2026-11-30)
**Context:** owner instruction "proceed and fix everything and move to the next step that's not built" (2026-11-30).
**Decision:**
1. **Migration 1300 (booking operations) — retroactive record.** Check-in reversal (`checked_in → confirmed`, needs
   `bookings.override` and a reason) and `app.cancel_recurring_series` (cancels not-yet-started occurrences, needs
   `bookings.recurring` and a reason), both through `transition_booking`, were shipped on 2026-11-29 without a decision
   record. Covered by `tests/db/booking-ops.test.ts`; accepted as built.
2. **Organizers must use MFA** (migration 1800): `is_member`, `has_permission` and `my_permissions` now require aal2
   for staff roles **and** the organizer role (`app_private.mfa_required`). The portal redirects aal1 organizers to the
   existing enrol/verify page. Closes the open item from D-051.
3. **Member-only games enforced:** `games.members_only`; `register_game_player` admits only phones of active customers
   whose membership is valid on the game day and whose plan grants member-only games (AW062).
4. **Packages** (`package_products`, `customer_packages`, `package_redemptions`): prepaid session bundles, price recorded
   only (Phase 04 collects), validity window, redemption serialised per package (row lock; 10 concurrent requests for 3
   remaining sessions → exactly 3), void and cancel with reasons, no DELETE.
5. **Guardians** (`customer_guardians`): parent/guardian ↔ child links between customers, pick-up permission, no self or
   circular links; added by phone on the profile, listed on `/app/guardians`.
6. **`driver.js` pinned exactly** to 1.14.0 (was `^`, against the exact-version rule).
Still not enforced: the plan "book N days ahead" perk (bookings are not yet linked to customer ids). Loyalty (Phase 10)
and customer credits/wallet (Phase 04 ledger) remain planned; finance, communications, affiliates and AI stay gated on
D-010 / provider authorization / B-07.

### D-054 Shareable DEMO login without MFA (2026-11-30, owner request)
The owner needs a demo login (`demo.owner@example.com`) that prospects can use without an authenticator app.
Decision: an **explicitly marked DEMO organization** (`app.organizations.mfa_exempt`, migration 2000) admits staff at
aal1. Narrow by construction: opt-in per organization and settable only with an admin connection (no column grant);
a check constraint refuses the flag on any non-DEMO organization, so real data always requires aal2 (D-053 unchanged
for real organizations); the database functions (`is_member`, `has_permission`, `my_permissions`) and the app gate
(`decideStaffAccess`) apply the same rule; at aal1 a user can enter only an exempt organization. Tested in
`tests/unit/auth-gate.test.ts` and `tests/db/demo-mfa-exempt.test.ts`. Set on the hosted DEMO organization only.
Risk accepted by the owner: anyone with the shared password can act as the DEMO owner on DEMO data; rotate the
password after a demo round, and never set the flag on a real organization.

### D-055 Academy billing ahead of the payment provider (2026-11-30, owner request)
The owner asked for the academy "Invoices & payments" and "Outstanding balances" pages. Decision: build the slice of
Phase 04 that needs **no payment provider** (D-010 stays open, rule 13 untouched — nothing moves money or calls a gateway):
- **Invoices** (migration 2100): draft → issued; lines computed in SQL (qty × unit, VAT per line half-up to the fil, 5%
  when `organization_settings.vat_registered`, else 0); a contract with a rate pre-fills the first line (per-session =
  booked sessions in the period). Issuing assigns a **gap-free number per type and Dubai calendar year** under a row
  lock (`INV-2026-00001`), snapshots bill-to and supplier TRN, and locks the document (triggers refuse UPDATE/DELETE).
- **Payments** are recorded by staff (bank transfer, cash, card terminal, cheque) with a receipt number; never edited or
  deleted — a mistaken payment is **reversed** with a reason. **Allocations** to invoices are capped by both the
  payment's remainder and the invoice's outstanding amount, under row locks; immutable.
- **Credit notes** reduce the outstanding amount (≤ outstanding; VAT share proportional); immutable, numbered `CN-…`.
- **Outstanding / aging** are derived views (`invoice_summary`, `academy_balances`), never stored.
- Permissions: `invoices.read` (OW MG AC RC AU), `invoices.issue` (OW MG AC — also reverses payments),
  `payments.collect` (OW MG AC RC), `credit_notes.issue` (OW MG AC).
Not included yet (Phase 04 proper): double-entry journal postings, cash-register sessions, refunds of money out, online
payment, POS, customer (non-academy) invoices, PDF generation beyond print-to-PDF. ⚖ VAT treatment, numbering format and
tax-invoice fields must be confirmed by Al Wasl's accountant before real invoices are issued; until then real
organizations should treat invoices as drafts for review.

### D-056 Academy communications desk, loyalty and customer credits (2026-11-30, owner request)
The owner asked to build "Academy communications", "Loyalty" and "Customer credits". Migration 2200.
- **Communications desk, not a sender.** No email/WhatsApp provider is authorized (Phase 07, rule 13), so the system sends
  nothing: staff prepare a message (templates with `{academy}`, `{contact}`, `{outstanding}`, `{venue}`), it is saved to
  an immutable log, and a `wa.me` / `mailto:` link opens it in the staff member's own WhatsApp or email app. Inbound
  messages can be logged by hand. Automatic sending and replies remain Phase 07.
- **Loyalty** (pulled forward from Phase 10): an immutable points ledger per customer (earn / redeem / signed correction
  with reason; never below zero, row lock per customer), a reward catalogue, tiers derived from lifetime earned points
  (`loyalty_settings`: points per visit, silver / gold thresholds, on/off). Points are not money. Automatic earning from
  bookings waits for bookings linked to customer accounts (Phase 05).
- **Customer credits** (pulled forward from Phase 04): an immutable store-credit ledger in fils — top-ups recorded as
  received (with method), goodwill / refund credit (credits.issue, reason required), use (with what it paid for),
  one reversal per entry and only while the credit is unspent; balances derived and never negative (row lock). Not yet
  linked to invoices or online payment. ⚖ VAT/revenue treatment of top-ups (D-017) to be confirmed by the accountant.
- Permissions: `communications.read` (all staff but marketing), `communications.manage` (OW MG RC), `loyalty.manage`
  (OW MG RC), `credits.use` (OW MG AC RC), `credits.issue` (OW MG AC). Loyalty and credits pages read with `customers.read`.

### D-057 The dome splits into 9 mini pitches (2026-11-30, owner request)

- The owner confirmed each of the 3 indoor pitches can be split into 3 mini pitches (9 in total). Modelled as **layout
  data only** (D-034) — no engine or schema change: each pitch gets three extra physical units (thirds `IN-nA/B/C`);
  `PITCH-n` consumes its own ground plus its three thirds, a mini `PITCH-nX` consumes one third, `FULL-DOME` all twelve.
  The exclusion constraint therefore lets 1A, 1B and 1C run side by side while each blocks Pitch 1 and the Full Dome
  (and vice versa). Test: `tests/db/facility-config.test.ts`.
- The dashboard derives each resource's role (pitch / Full Dome / mini) from its unit mapping (`layoutRoles`), so a
  layout without minis keeps working. Expanded dome map: **3 pitches / 9 pitches** switch; minis are live and bookable.
  The calendar shows a mini column only when it has a booking that day (always selectable in the filter).
- Applied to the DEMO layout locally and on the hosted DEMO organization (existing allocations on a pitch's ground were
  extended to its thirds in the same transaction, guard re-enabled). The Full Dome is no longer labelled "9-a-side".
- ⚖ Open (B-02): mini-pitch player size and real prices (DEMO uses half the pitch's DEMO price); the UNCONFIRMED Al Wasl
  template does not yet contain minis.

### D-058 Affiliates & commissions, partners and vouchers ahead of Phase 04 (2026-12-01, owner request)

- Built on the owner's request (as D-055 academy billing) before Phase 04 payments, following `AFFILIATE_COMMISSION_SPEC.md`
  with these L0 adaptations. Migrations 2300 (permissions + directory), 2310 (rules), 2320 (referral codes), 2330
  (commission ledger), 2340 (payouts), 2350 (partners, offers, voucher redemptions). Nine pages under `/app/affiliates`.
- **Attribution:** no public booking site exists (D-047), so a referral is a code quoted by the customer and recorded by
  staff against the booking (one per booking). Click tracking waits for online booking (Phase 05).
- **When earned (owner, 2026-12-01):** customers pay before they play, so a commission is created automatically when the
  referred booking is **completed (played)** — no waiting period. Base = booking price **excluding VAT** (vat_bp on the
  rule version). ⚖ The accountant still confirms the base / VAT treatment (spec §5, B-07); switch to collected payments
  in Phase 04.
- **Rules:** versioned and immutable; precedence affiliate > category > global; the 5 % client rate is the DEMO global rule.
- **Payouts:** monthly bundles of approved commissions; minimum payout (default AED 100) rolls smaller balances over; two
  different approvers (payouts.approve); the transfer is made outside the app and only recorded (no provider, D-010);
  a commission can never be in two live payouts; numbered PAY-YYYY-NNNNN.
- **Partners & vouchers (Phase 08 L0):** partners and offers are entered by staff (no partner API is claimed); a voucher
  code is redeemed once per offer; offers can record what the partner pays back (partner receivable); discounts are
  recorded, not applied to prices, until Phase 04.
- Permissions: affiliates.read, affiliates.manage, referrals.record, commissions.approve, payouts.request,
  payouts.approve, partners.manage, vouchers.redeem (grants in `catalogue.ts`). A second DEMO login
  (demo.accountant@example.com, accountant) exists on the hosted DEMO organization so the two-person payout flow can be shown.

### D-059 Marketing & communications: desks, coupons, promotions, campaigns, automations, retention (2026-12-01, owner request)

- Built on the owner's request ("develop this part") page by page, each deployed and tested live before the next.
  Migrations 2400 (permissions `marketing.read` / `marketing.manage`, message log linked to customers / campaigns /
  automations), 2410 (coupons), 2420 (promotions), 2430 (campaigns + visit activity), 2440 (automations), 2450 (retention
  read functions), 2460 (campaign "at risk" audience). Pages under `/app/marketing`.
- **No provider is connected** (CLAUDE.md rule 13: Gmail / WhatsApp Business need written authorization + credentials).
  The Gmail inbox and WhatsApp desks, campaigns and automations PREPARE and LOG messages; each one opens in the staff
  member's own Gmail / WhatsApp (`wa.me`, Gmail compose, `mailto:`). The system sends nothing and reads no mailbox.
- **Coupons:** venue codes (percent half-up with cap, or fixed; minimum, dates, total and per-customer limits), one per
  booking, voidable with a reason. The discount is recorded against the booking; prices are not changed until Phase 04.
- **Promotions:** real, time-boxed price changes through the booking engine — materialised as pricing rules at the base
  rule's priority + 100, clipped to the promotion's days / hours / dates (`pricing_rules.promotion_id`). New quotes and
  bookings get the promo price; existing bookings keep theirs; two promotions on one slot are refused (AW030). Needs
  `pricing.manage` + `marketing.manage`.
- **Campaigns:** audiences are computed live and contain **only customers with marketing consent** and a number / address
  for the channel (everyone, members, new, regulars, at risk, lapsed, birthdays). One logged message per customer per
  campaign; results = recipients who booked within 14 days of their message, value, coupon uses.
- **Automations:** booking reminder (24 h), thank-you (48 h after play), membership expiring (7 days), win-back (30+ days,
  monthly), birthday (yearly). The system computes the due queue; staff log or skip each item; `automation_key` makes each
  message unique. Reminders / membership notices are service messages; the others require consent.
- **Retention:** visits = confirmed / checked-in / completed bookings whose phone matches a customer. Exclusive groups
  (active < 14 days, at risk 14–30, lapsed 30+, never played), repeat rate, 6-month cohorts; the win-back button creates a
  campaign for the same group. Totals need `marketing.read`; names need `customers.read` or `marketing.manage` (PDPL).
- ⚖ Open: provider authorization for real sending / inbox sync (Phase 07); D-016 hosting region / PDPL for marketing data.

### D-060 Finance section without a payment provider (2026-12-01, owner request)

- Built on the owner's request ("develop the finance section") page by page, each deployed and tested live before the next.
  Extends the academy billing documents (D-055) instead of a parallel model. Migrations 2500 (booking payments), 2510
  (booking invoices), 2520 (refunds), 2530 (products, stock, POS), 2540 (expenses, cash drawer, audited exports), 2550
  (grants aligned to PERMISSION_MATRIX). Ten pages under `/app/finance`.
- **No provider (D-010 open, rule 13):** money is taken at the desk (cash, card terminal, transfer, cheque) and recorded;
  nothing charges a card or calls a gateway. Receipts RCT-, invoices INV-, credit notes CN-, refunds RFD-, sales POS-,
  expenses EXP- are gap-free per year and immutable; corrections are reversals, credit notes, refunds or voids with a reason.
- **Payments:** a payment belongs to exactly one of academy / booking / POS sale. A booking can be paid in parts up to its
  price; fully paying a held booking confirms it through the engine's own `transition_booking` (booking price never changed).
- **Invoices:** booking invoices are tax invoices with VAT-INCLUSIVE lines (booking prices include VAT): VAT = gross × r /
  (1 + r) half-up, net = gross − VAT. Issuing applies the booking's payments; later payments apply automatically.
- **Refunds:** against a payment, never more than what is left; above a threshold (default AED 500, configurable) a
  DIFFERENT approver (refunds.approve) completes it. If the payment was on an invoice a credit note is issued automatically
  and the invoice's paid amount is reduced by the refund. A payment with refunds can no longer be reversed.
- **POS / add-ons / inventory:** products (add-ons and goods, VAT-inclusive price); stock = immutable movements; a sale
  refuses more than the stock on hand; add-ons for a game are a sale linked to the booking. Same-day void returns stock and
  reverses the receipt; older sales are refunded.
- **Expenses:** input VAT entered or computed; "paid from the drawer" reduces expected cash.
- **Reconciliation:** cash drawer sessions with a BLIND count (expected = float + cash receipts − cash refunds − drawer
  expenses, shown only to supervisors); a variance above AED 20 (configurable) needs a different approver; day-by-day table.
- **Revenue dashboard / reports:** derived from documents only (no estimates): collected vs. booked, VAT summary (output in
  invoices, credit notes, POS and un-invoiced booking payments; input on expenses), management summary on a cash basis,
  aged receivables, CSV exports (finance.export, each written to audit_logs).
- New permissions: refunds.issue, refunds.approve, pos.sell, inventory.manage, expenses.record, cash.manage, finance.export
  (grants per PERMISSION_MATRIX).
- ⚖ Open: double-entry ledger postings (Phase 04 ledger), tax point for bookings, tax-invoice fields and e-invoicing, input-VAT
  recovery, the venue TRN (not on file — invoices show "TRN missing"); payment provider D-010 for card / online payments.

### D-061 Service requests for parties, events, games and bookings (2026-12-01, owner request)

- Owner request: let guests / customers / organizers ask for extras (drinks, speakers, DJ, decorations, cake, furniture…)
  and give staff one place to see and handle them. Migration 2560; page `/app/requests` (Operations), panels on the
  parties list and the event page, "Extras" on the organizer portal game page.
- Catalogue = products marked requestable (new kind `service` besides add-ons and goods): fixed VAT-inclusive price or
  "price on request", optional notice period (hours before the start, enforced: AW110), Arabic name, description.
- A request belongs to exactly one party / event / game / booking; statuses requested → confirmed (agreed price) /
  declined (reason) → delivered, or cancelled; never deleted. Staff record (bookings.create / sports.manage) and decide
  (bookings.modify / sports.manage); organizers request catalogue items for their own games and may cancel while requested.
  Free-text items (not in the catalogue) are staff-only.
- Charging: a confirmed / delivered priced request is charged once as a POS sale linked to the underlying booking (receipt in
  Payments, VAT-inclusive); the booking's own price never changes (booking engine untouched).
- No public customer portal exists (D-047), so customers ask through staff (phone / WhatsApp desk) until Phase 05.

## D-062 — Al Wasl Intelligence: Claude, typed tools, confirmed changes (2026-12-01, owner request)
Owner request: an assistant "as powerful as the GoHighLevel AI chat" that answers anything about the CRM and can add, edit
and delete names and contacts. Owner choices: provider **Claude (Anthropic)**; writes need a **confirm card for every change**.
- Supersedes D-011's provider (OpenAI → Claude `claude-opus-5-5`, Messages API, adaptive thinking, server-side fallbacks
  enabled) and its "no write tools in Phase 09". CLAUDE.md rule 15 amended accordingly.
- The loop runs in the app (`src/modules/intelligence/server/agent.ts`), because every tool must run as the signed-in staff
  member under RLS. `ANTHROPIC_API_KEY` is a server-only setting (bundle-secret scan covers it); without it the assistant
  reports "not connected". Data sent to Anthropic: the question and the tool results it needs — open under D-016 (PDPL).
- Read tools: domain tools (customers, bookings, availability, revenue, VAT, receivables, requests, games/events/parties,
  retention, overview) plus `query_records` / `aggregate_records` over a whitelist of ~50 entities. These take typed filters
  (column checked against the catalogue the user can see, values always bound parameters, secrets-like columns hidden) —
  never SQL text.
- Write tools (create/edit/archive/restore customer, create/cancel/move booking, record a desk payment, request/update an
  extra, issue a membership) only create an `ai_action_proposals` row with a before → after summary. "Confirm" re-validates,
  re-checks the permission and runs the same SQL as the app's own forms in one transaction with an audit reason; proposals
  expire after 30 minutes and decide once. "Delete" a customer = archive (history, invoices and audit are kept).
- Migration 2570: `ai_conversations` (private to the user, append-only transcript), `ai_tool_executions` (immutable; visible
  to the user and `audit.read`), `ai_action_proposals` (audited). Rate limit 20 messages / minute / user.

## D-063 — Al Wasl Intelligence via OpenRouter / any OpenAI-compatible router, with model fallbacks (2026-12-01, owner)
Owner: the direct Anthropic API is too expensive; use **OpenRouter** with fallbacks now, and later a self-hosted router
(the owner's own server). Supersedes the provider part of D-062; everything else in D-062 (typed tools, RLS, confirm cards,
storage, audit) is unchanged.
- One OpenAI-compatible Chat Completions client (`src/modules/intelligence/server/provider.ts`, plain `fetch`, no SDK;
  `@anthropic-ai/sdk` removed). Configuration only, server-side: `AI_BASE_URL` (default `https://openrouter.ai/api/v1`),
  `AI_API_KEY` (secret; in the bundle-secret scan), `AI_MODELS` (ordered, comma-separated: primary first, then fallbacks).
  Switching to the self-hosted router = changing `AI_BASE_URL` / `AI_API_KEY` / `AI_MODELS`; it must speak
  `/chat/completions` with function tools and be reachable from Vercel over HTTPS.
- Fallback is client-side so it works with any router: on timeout (90 s), network error, 408/429/5xx, or an error body the
  next model gets the same request; a rejected key (401/403) stops at once. The answering model is shown under each answer.
- Models must support tool (function) calling; quality of answers and of proposed changes depends on the chosen models.
  Confirm cards still guard every change. No project / user / organization identifiers are added to requests (no
  attribution headers). Data flow: question + tool results → OpenRouter → the selected model provider — the owner should
  set OpenRouter's privacy settings (no prompt logging / training) — still open under D-016 (PDPL).
- Transcripts are now stored in Chat Completions format (system prompt is not stored; it is sent fresh each turn).


## D-064 — Phase 05 as a customer portal only (2026-12-01, owner)
Owner choice: "Customer portal only" — D-047 stays (no public marketing / landing page; sign-in remains the entry).
- Customers sign up at `/{locale}/sign-up` (Supabase Auth; the sign-in page links to it) and join a venue at
  `/{locale}/account/join` (name + mobile). They become NON-staff members with the system role `customer` (no MFA)
  linked 1:1 to a CRM row (`customers.user_id`). An existing CRM row is linked only by the account's **confirmed** e-mail;
  a phone used by another customer is refused (AW111) — reception merges such cases.
- Customers get no table grants. Everything is a SECURITY DEFINER `app.portal_*` function scoped to the caller's own row
  (migration 2600): profile, memberships, packages, family, points, credit, bookings (matched by phone, the CRM
  convention), invoices, availability, book, cancel.
- Booking: only resources marked online-bookable (owner toggles them in Settings), online price rules, through
  `create_booking_core` (channel `online`, exclusion constraint, idempotency key). Without online payments the booking is
  confirmed and paid at the venue. Limits per venue in `portal_settings` (off by default): booking window, upcoming-booking
  cap, online-cancellation notice; paid bookings are cancelled by reception (refunds). `get_availability` now wraps the
  shared `app_private.availability_core`; customer cancellation uses `app_private.cancel_booking_core` (the same statements
  as `transition_booking`).
- Staff: Settings → "Customer portal" (organization.settings) and "Pitches customers can book online" (facilities.manage).

## D-065 — Online card payments: Stripe Checkout, off until configured (2026-12-02, owner) — resolves D-010 for the adapter
Owner choice: **Stripe**. Built dormant: nothing is charged until the owner adds keys AND switches the mode on.
- Hosted Stripe Checkout (no card data in this system), plain `fetch` client (`src/modules/payments/stripe.ts`).
  Server-only env: `STRIPE_SECRET_KEY` (sandbox `sk_test_…`; a live key is refused unless `STRIPE_LIVE_AUTHORIZED=yes`,
  the owner's written go-live authorization, rule 13), `STRIPE_WEBHOOK_SECRET`. Both are in the bundle-secret scan.
- Venue mode (Settings → Customer portal): off | optional ("Pay online" for unpaid portal bookings) | required (a portal
  booking is held as `pending_payment` for 40 min and the customer goes straight to Checkout; unpaid holds expire).
- Migration 2610: `online_payments` (one row per Checkout Session, exact amount due), payment method `online_card`.
  `app.portal_pay_start/attach/failed` run as the customer. The webhook `POST /api/v1/payments/stripe/webhook` verifies
  the `Stripe-Signature` (HMAC-SHA256, 5-min window) and then calls `app_webhook.stripe_settle` — the only function in its
  own schema, usable only by `app_server` (no service-role key). It settles only a session this system opened, for exactly
  the stored amount and currency; idempotent per event and session; records a normal receipt (audited as `system` with the
  Stripe event id), confirms a fully paid pending booking, applies the payment to an issued booking invoice. Money that
  arrives for an expired/cancelled booking is recorded and flagged `needs_refund` (refunds stay the two-person flow, D-060).
- Not verified against Stripe yet: no keys in this environment. Sandbox end-to-end (Phase 04 AC) runs once test keys exist.

## D-066 — Message delivery via Resend (e-mail) and WhatsApp Cloud API, off until configured (2026-12-02, owner)
Owner choice: build both providers ready-to-connect. Supersedes the "nothing is sent by the system" limitation of
D-056 / D-059 only where the venue switches a channel on AND the server has the keys; otherwise the desks keep working as
prepare + log.
- Server-only env: `RESEND_API_KEY`, `MAIL_FROM` (domain verified in Resend), `WHATSAPP_ACCESS_TOKEN`,
  `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` (default v22.0). Keys are in the bundle-secret scan.
- Migration 2620: `delivery_settings` (per venue: e-mail on/off, WhatsApp on/off, booking confirmations, approved WhatsApp
  template + language; organization.settings) and `message_deliveries` (immutable; one `sent` row per message at most; failed
  attempts keep the provider's reason). Every system-sent message is first a normal `communications` row.
- Staff: "Send now" next to a just-logged outbound message on the WhatsApp desk, e-mail inbox and campaign recipients
  (communications.manage). WhatsApp free text is accepted by Meta only within 24 h of the customer's last message
  (error 131047 is shown plainly); outside it staff use their own WhatsApp or an approved template.
- Customers: after a pay-at-venue portal booking, `app.portal_confirmation` generates the confirmation text in SQL (the
  customer cannot set text or address), logs it and the app sends it: e-mail, and WhatsApp only through the approved
  template (params: name, reference, pitch, date/time). Confirmation of Stripe-paid bookings is not sent automatically yet.
- Not verified against Resend / Meta: no keys in this environment.
