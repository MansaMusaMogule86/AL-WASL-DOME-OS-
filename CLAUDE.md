# CLAUDE.md — AL WASL DOME OS

Engineering guide for AI agents and humans working in this repository.
Developed by Mansas Moguls for Al Wasl Dome (Dubai, UAE).

## Current status

- **Phase 00** (architecture) — approved ("Go", 2026-11-28).
- **Phase 01** (foundation) — complete; gate PASS.
- **Phase 02** (facilities, availability, booking engine) — implemented (D-034); sign-off requires the client-confirmed
  facility layout (B-02) loaded with `pnpm facilities:import`. **Do not begin Phase 03** before Phase 02 sign-off —
  exceptions: the academy *directory* (academy batch A, D-045), which does not touch bookings or the layout, and the
  **booking calendar** (implementation module 01, D-046) on the DEMO layout over the existing engine (no schema change),
  and the **academy operational set** (D-048: contracts as terms only, contract/camp allocation through the booking engine,
  training schedules, coaches & representatives, camps without paid registration, non-financial performance, settings).
  Communications (provider authorization) remain gated; academy billing was owner-authorized as D-055 (below).
  Also the **in-app notification centre** (D-049, migration 1400; derived from `audit_logs`). Email/WhatsApp/push
  delivery needs a provider + written authorization and is not built. And the **sports & events section** (D-050,
  migration 1500: games, teams, leagues, tournaments, events, ticketing, parties — every pitch through the booking
  engine; prices recorded, never collected until Phase 04) and its part 2 (D-051, migration 1600: match statistics,
  group stage + knockout, ticket QR / camera check-in, **organizer portal** at `/{locale}/organizer` for the non-staff
  `organizer` role — requests need staff approval) and **customers & memberships** (D-052, migration 1700: CRM
  foundation, plans/perks, digital + NFC member cards, member desk; discounts and Wallet passes wait for Phase 04 / accounts)
  and D-053 (migration 1800: **organizers require MFA**, member-only games enforced, packages, guardians), and D-054
  (migration 2000: a DEMO organization explicitly marked `mfa_exempt` admits staff without MFA — never a real one), and
  D-055 (migration 2100: **academy billing** — invoices, manually recorded payments, credit notes, balances; no payment provider),
  and D-056 (migration 2200: academy **communications desk** that prepares/logs messages — nothing is sent by the system —,
  **loyalty** points and **customer credits** ledgers). D-057: the DEMO dome splits into **9 bookable mini pitches** (layout data only, no schema change). D-058 (migrations 2300–2350): **affiliates & commissions** (directory, versioned rules, referral codes, commissions earned when a referred booking is played, two-approver payouts recorded manually), **partners** and **vouchers**. D-059 (migrations 2400–2460): **marketing & communications** — Gmail/WhatsApp desks that prepare + log (nothing is sent by the system), coupons, promotions (price rules through the booking engine), consent-only campaigns, automation due-queue, retention. D-060 (migrations 2500–2550): **finance** without a payment provider — desk payments for bookings, booking tax invoices (VAT-inclusive), refunds with two-person approval, POS / add-ons / inventory, expenses, blind-count cash drawer, revenue dashboard, VAT summary and audited CSV exports. D-061 (migration 2560): **service requests** — requestable catalogue, staff queue, party/event/game/booking extras, organizer requests, charged as POS sales. D-062 (migration 2570): **Al Wasl Intelligence** — typed read tools + confirm-card write proposals; transcripts private and append-only, every tool call logged. D-063: the model is reached through OpenRouter or any OpenAI-compatible router (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODELS` = primary + fallbacks; server only). D-064 (migration 2600): **customer portal** (Phase 05 as portal only — still no public landing page): `/{locale}/sign-up`, `/{locale}/account` (join, book online-bookable pitches, bookings, cancel, invoices, profile); customers are the non-staff `customer` role and use only `app.portal_*` functions. D-065 (migration 2610): **Stripe Checkout** for portal bookings (off | optional | required), webhook settles through `app_webhook.stripe_settle` (app_server only); sandbox keys only unless `STRIPE_LIVE_AUTHORIZED=yes`. D-066 (migration 2620): **Resend + WhatsApp Cloud API** sending, off until configured and switched on per venue.
- Open client decisions: D-015 brand assets, D-016 hosting region / PDPL (D-010 resolved as Stripe, D-065; live use needs written authorization).

## Source of truth

| Topic | Document |
|---|---|
| Architectural decisions (single source of truth) | `docs/DECISIONS.md` |
| Phases, gates, acceptance criteria | `docs/IMPLEMENTATION_ROADMAP.md` |
| Schema | `docs/DATABASE_SCHEMA.md`, `docs/ERD.md` |
| Booking integrity | `docs/BOOKING_ENGINE.md` |
| Money | `docs/FINANCIAL_ARCHITECTURE.md` |
| Security & roles | `docs/SECURITY.md`, `docs/PERMISSION_MATRIX.md` |
| Risks | `docs/RISK_REGISTER.md` |

If code and a document disagree, stop and reconcile: either the code is wrong or the document must be updated via a new decision record.

## Non-negotiable rules

1. Inspect existing code before modifying. Never rebuild working functionality.
2. One phase at a time. A phase is complete only when its acceptance tests pass **and were actually run** — evidenced by a
   committed `docs/verification/LAST_RUN.md` showing PASS for the commit being signed off (hosted CI is not used, D-032).
3. Never fabricate test results, API capabilities, endpoints, credentials or financial data.
4. Never hardcode secrets. Secrets come from the environment / Supabase Vault only.
5. Every tenant-owned row carries `organization_id`; every query is tenant-scoped; RLS is enabled and **forced** on every tenant table.
6. Money is `bigint` minor units (fils for AED) + ISO 4217 currency code. No floats, no `numeric` arithmetic in JS.
7. Timestamps are `timestamptz` stored in UTC. Business dates/display use `Asia/Dubai`.
8. Booking availability authority is PostgreSQL (exclusion constraint). Redis is never the authority.
9. Financial documents are immutable once issued; corrections are reversals/credit notes, never UPDATEs.
10. Every privileged/financial mutation writes an `audit_logs` row in the same transaction.
11. UI strings are localized (en, ar). Layout must work in RTL.
12. Demonstration data is always prefixed `DEMO` / flagged `is_demo = true` and never mixed with operational data.
13. No deploys, production migrations, or live merchant/API connections without explicit written authorization.
14. The service-role key never reaches the browser and is only used in server jobs/webhooks with explicit org scoping.
15. The AI assistant never executes free-form SQL; it calls whitelisted, typed tools that run as the signed-in user (RLS).
    Its write tools only create proposals; a change runs only after a staff member confirms it (D-062).

## Conventions (effective from Phase 01)

- Package manager: `pnpm`. Node 22 LTS.
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`.
- Modules live in `src/modules/<domain>/` with `server/` (actions, queries), `schemas.ts` (Zod).
- **Next.js 16 differs from older versions** — read `node_modules/next/dist/docs/` before using an API
  (e.g. `middleware` is now `src/proxy.ts`; `forbidden()` is experimental and not used).
- DB access from request context: `asCurrentUser(claims, tx => …)` (wraps `withRls`, `src/db/rls.ts`). The app connects as
  `app_server`, which has **no table privileges** — anything outside `withRls` fails with `permission denied`.
- Tables live in schema `app` (not `public`); security helpers in `app_private`. Migrations: `supabase/migrations/*.sql`
  (SQL is the source of truth; `src/db/schema` mirrors it and `tests/db/schema-drift.test.ts` enforces it).
- Every page calls `requireStaff()` / `authorize(locale, permission)`; layouts are not a security boundary.
- REST routes use `handle(request, permission, …)` (`src/lib/api/handler.ts`): problem+json, same-origin check, rate limit.
- Booking writes go ONLY through the SQL functions in migration 0800 (never direct INSERT/UPDATE); facility layouts are
  data, never code (D-034).
- Server Actions return translation keys, never raw provider/database errors.
- New UI strings go in both `src/i18n/messages/en.json` and `ar.json` (`pnpm i18n:check`).
- Dependencies: exact versions; pnpm refuses releases younger than 14 days (`pnpm-workspace.yaml`).
- Commits: conventional commits (`feat(bookings): ...`).
- Every phase ends by updating `docs/PROJECT_STATUS.md` and relevant docs.

## Entry & branding assets (fixed — do not reverse; D-047)

**There is no public landing / marketing page.** `/` → `/en|/ar` (proxy) → `src/app/[locale]/page.tsx`, which only routes via
`requireStaff()`: visitors → `/{locale}/sign-in`; MFA pending → `/{locale}/mfa`; non-staff → `/{locale}/no-access`;
fully authenticated staff → `/{locale}/app`. Never add a landing page or a "Staff sign in" intermediate step.

Single source: `BRANDING` in `src/lib/site.ts`.

| Where | Asset |
|---|---|
| All auth pages — the app's entry (sign-in, password recovery/reset, MFA enrol/verify, invitation) — shared `(auth)/layout.tsx`, **single centred column**: minimal header → artwork (≈500–650px, whole) → card (max 420px, centred in the viewport) → secure-access note → footer. **No split screen** (superseded 2026-11-29) | `/branding/og-image.png` |
| Open Graph / Twitter preview | `/branding/og-image.png` |
| Authenticated dashboard hero ONLY | `/branding/facilities/al-wasl-dome-interior.webp` |
| Logo | `/branding/al-wasl-logo.png` |

Never use the Dome interior photo on auth pages; never crop, darken or regenerate the OG artwork.

## Commands

| Command | Purpose |
|---|---|
| **`pnpm verify`** | **The quality gate (D-032)**: everything CI would run, locally, incl. real Supabase + pooler + E2E + gitleaks. Writes `docs/verification/LAST_RUN.md` |
| `pnpm verify --quick` | Static + unit + build + bundle scan + DB (plain PG) — run before every push |
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js |
| `pnpm lint` · `pnpm typecheck` · `pnpm i18n:check` | Static checks |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:db` | DB tests; starts a throwaway local PostgreSQL via `scripts/test-db.sh` unless `TEST_DATABASE_ADMIN_URL` is set |
| `pnpm test:e2e` | Playwright; `E2E_SUPABASE=1` enables the full MFA journey (needs a running Supabase stack) |
| `pnpm check:bundle-secrets` | After `build`: fails if server secrets appear in client bundles |
| `pnpm org:bootstrap -- --slug … --owner-email …` | Operator: create a REAL organization (needs `ADMIN_DATABASE_URL`) |
| `pnpm seed:demo` | DEMO organization + staff + DEMO facility layout (local Supabase only) |
| `pnpm facilities:import -- --file … [--dry-run]` | Operator: load a facility layout (real imports need client sign-off + explicit prices) |
| `pnpm academies:import -- --org <slug> --file docs/research/academies.preliminary.json [--dry-run]` | Operator: idempotent load of preliminary academy research (directory only; never contracts/bookings/invoices) |

In this cloud sandbox Playwright needs `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` (`pnpm verify` sets it automatically).
Supabase images are pulled from docker.io (`SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`, set by `pnpm verify`).
DB connections must keep `prepare: false` and `max_pipeline: 1` (Supavisor transaction mode, D-033).
