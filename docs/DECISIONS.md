# Architecture Decision Log (single source of truth)

Status values: `PROPOSED` (needs approval) · `ACCEPTED` · `SUPERSEDED` · `VERIFIED` (accepted + evidence).
Changing a decision requires a new entry that supersedes the old one.

| ID | Decision | Status |
|---|---|---|
| D-001 | Modular monolith, single Next.js app | PROPOSED |
| D-002 | Physical-unit occupancy model with GiST exclusion constraint | PROPOSED · evidence ✔ |
| D-003 | PostgreSQL is the sole availability authority; Redis for rate limiting only | PROPOSED |
| D-004 | Drizzle + RLS via transaction-scoped role & claims (`withRls`) | PROPOSED · evidence ✔ |
| D-005 | Money as bigint minor units; integer-only arithmetic | PROPOSED |
| D-006 | Append-only double-entry ledger; immutable issued documents | PROPOSED |
| D-007 | Pin drizzle-orm 0.45.x (not 1.0 RC) | PROPOSED |
| D-008 | TypeScript version chosen by Phase 01 compatibility matrix (7.0.x preferred, 6.0.x fallback) | PROPOSED |
| D-009 | Defer Trigger.dev to Phase 07; outbox + pg_cron/Vercel Cron until then | PROPOSED |
| D-010 | One payment provider at launch behind `PaymentProvider` adapter; Tap vs Stripe chosen by merchant evaluation | **NEEDS CLIENT DECISION** |
| D-011 | LLM behind `LlmProvider` adapter; OpenAI per baseline; tool-only, no SQL | PROPOSED |
| D-012 | Multi-tenant schema, single-tenant operation (Track A) | PROPOSED |
| D-013 | Holds are bookings in status `held` (no separate `booking_holds` table) | PROPOSED · evidence ✔ |
| D-014 | Maintenance/facility blocks occupy units through the same allocation table | PROPOSED |
| D-015 | Brand colors/fonts provisional until official assets supplied | **NEEDS CLIENT INPUT** |
| D-016 | Hosting/data region selection | **NEEDS CLIENT + LEGAL INPUT** |
| D-017 | Customer stored value (wallet/credits) modelled as a liability ledger account | PROPOSED |
| D-018 | Supabase Vault for integration credentials; `integration_credentials` stores only Vault references | PROPOSED |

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
