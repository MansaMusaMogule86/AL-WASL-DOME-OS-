# Implementation Roadmap

Each phase: dependencies → tasks → deliverables → acceptance criteria (AC) → tests → rollback → gate.

## Execution order (owner brief 2026-11-29, D-043)
Phase numbers and gates are unchanged; the brief's batches set the **order** in which phases are executed.
Gap analysis: `docs/IMPLEMENTATION_GAP_MATRIX.md`.

| Batch | Scope | Phase(s) | State |
|---|---|---|---|
| A | Dashboard shell, navigation registry, owner overview | 01 upgrade | **Done** (D-041, D-042) |
| B | Reception booking calendar, customer CRM | 03 | Calendar **done on the DEMO layout** (module 01, D-046); customer CRM gated: Phase 02 sign-off (B-02) |
| Academy A | Academy directory, contacts, verification, profiles, navigation | 03 (directory only) | **Done** (D-045) |
| Academy B | Academy contracts, recurring academy bookings, academy calendar, conflict validation | 03 | **Done on the DEMO layout** (D-048, migration 1200): contracts (terms only), allocation, schedules, coaches, camps (scheduling), performance (operational), settings. Production use: B-02 |
| Academy C | Academy billing, statements, performance reporting | 04 | after finance gate |
| Academy D | Academy portal, affiliate link, camps, automation, AI reporting | 06–10 | per phase dependencies |
| C | Memberships, academies, operational workflows | 03 | after B |
| D | Finance: ledger, payments, refunds, invoices, POS, inventory, reconciliation | 04 | B-04, B-07 |
| E | Affiliates & commissions + affiliate portal | 08 (pulled forward) | spec ready: `AFFILIATE_COMMISSION_SPEC.md`; needs D |
| F | Football games, organizers, events, tournaments | 06 | needs B, D |
| G | Partners & vouchers (ENTERTAINER/Playo L0 manual) | 08 | B-05 |
| H | Communications & integrations | 07 | D-009 |
| I | AI intelligence, reporting, marketing automation | 09, 10 | |
| J | Migration, security & performance testing, production readiness | 11 | B-06 |
| — | **Public website & customer booking portal** | 05 | **not in the brief's sequence — owner to place it** (proposal: after D, since online booking needs payments) |
**Gate rule:** all AC tests executed and passing in CI; docs updated; PROJECT_STATUS updated; client review where marked.
**Al Wasl Guide requirement (permanent):** every newly released module must ship with stable `data-tour` targets in `src/modules/guide/types.ts`, permission-gated tutorial definitions in `src/modules/guide/registry.ts` (`en`/`ar` parity), and non-mutating Playwright tour verification before its phase gate passes.
Durations are deliberately not promised until team size is known.

## Phase 00 — Repository audit, architecture & specification ✅ APPROVED 2026-11-28
Deliverables: `CLAUDE.md`, `docs/*`, spikes. Gate: client approves decisions marked PROPOSED / NEEDS CLIENT.

## Phase 01 — Foundation (exact plan) — IMPLEMENTED 2026-11-28 (gate: see PROJECT_STATUS.md)

**Dependencies:** Phase 00 approval; D-008 resolution happens inside P01-T01; brand assets optional (provisional tokens allowed).
No production infrastructure: local Supabase (Docker) + CI only. Creating a Supabase dev project requires authorization.

| ID | Task |
|---|---|
| P01-T01 | Scaffold Next.js 16 App Router + TS strict with pnpm; run compatibility matrix: TS 7.0.x vs 6.0.x across `next build`, ESLint/typescript-eslint, drizzle-kit, Vitest, Playwright. Record D-008 |
| P01-T02 | Tailwind v4 + shadcn init; design tokens (DESIGN_SYSTEM §2); light/dark; fonts (OFL) |
| P01-T03 | next-intl: `[locale]` routing for `en`/`ar`, RTL `dir`, message catalogues, CI key-parity check |
| P01-T04 | Supabase local stack (Docker) + Drizzle 0.45.x config, migrations folder, `withRls` / `withServiceScope` helpers |
| P01-T05 | Migrations: extensions; organizations, venues, profiles, roles, permissions, role_permissions, organization_members, staff_profiles, organization_settings, audit_logs; helper functions; RLS policies (forced); audit triggers; immutability trigger for audit_logs |
| P01-T06 | Permission seed from PERMISSION_MATRIX (system roles) |
| P01-T07 | Auth: sign-in, sign-out, password reset, invite acceptance, **TOTP MFA enrollment & AAL2 enforcement for staff**, session refresh middleware |
| P01-T08 | `ActorContext` + `authorize()`; permission-aware navigation |
| P01-T09 | App shell: collapsible sidebar, top bar, command palette, keyboard shortcut registry, toasts, skeleton/empty/error states, confirmation dialog |
| P01-T10 | Organization & staff management screens (invite, role change, suspend) with audit |
| P01-T11 | Audit log viewer (owner/auditor) |
| P01-T12 | Security headers/CSP, Upstash rate limiting on auth routes (mock in CI), `server-only` guards, lint rule against secret imports |
| P01-T13 | Observability: Sentry (DSN optional; disabled when unset), OTel request ids |
| P01-T14 | CI (GitHub Actions): install, lint, typecheck, unit, DB tests (Supabase local or PG service), E2E (Playwright), secret scan, dependency audit |
| P01-T15 | `lib/money` (bigint fils, formatting, VAT helper skeleton) and `lib/dates` (Asia/Dubai business-day) with exhaustive unit tests |
| P01-T16 | DEMO seed: `DEMO Al Wasl Dome` org, demo staff per role (`is_demo`) |
| P01-T17 | Docs update: PROJECT_STATUS, DECISIONS (D-008, CSP, auth choices), SECURITY deltas |

**Acceptance criteria (Phase 01):**
1. `pnpm install && pnpm build && pnpm lint && pnpm typecheck && pnpm test && pnpm test:db && pnpm test:e2e` pass locally and in CI.
2. RLS matrix tests: for every Phase 01 table, an org-A user cannot select/insert/update org-B rows; a user without
   permission is denied at DB level even when the app check is bypassed.
3. Composite FK tests reject cross-org references.
4. `audit_logs` UPDATE/DELETE rejected for all app roles; membership/role changes produce audit rows.
5. Staff without MFA cannot reach `/app/*`; sensitive permission routes require AAL2.
6. Service-role key absent from client bundles (automated check on `.next` output).
7. `en`/`ar` key parity 100%; Playwright screenshot of shell in RTL passes; axe has no serious/critical violations on shell.
8. Money/date unit tests cover rounding and Asia/Dubai midnight boundaries.
9. No secrets in repo (scanner clean); `.env.example` complete.

**Rollback:** no production systems exist; rollback = revert commits / drop the local database. Down-migrations were
**not** written (TD-02): with no environment holding data, recreating the database is the rollback. A forward-only policy with
reviewed corrective migrations starts before the first real data is stored.

**As-built deviations:** migrations in `supabase/migrations` (D-028); app schema `app` (D-019); invitations table (D-021);
shadcn registry unavailable → hand-authored components (D-024); Cache Components off (D-025).

## Phase 02 — Database foundation: facilities, availability, booking engine — IMPLEMENTED 2026-11-29 (gate: PROJECT_STATUS.md; layout confirmation pending B-02, D-034)
Deps: Phase 01; **B-02 resolved** (physical layout). Tasks: facilities/physical units/resources/mappings, operating hours,
availability rules, pricing rules, bookings + allocations (D-002), state machine functions, holds + pg_cron sweep,
recurring preview/create, blocks, availability API, idempotency keys, booking REST endpoints, OpenAPI.
AC: Phase 00 spike tests ported into the suite; race test ≥ 100 concurrent attempts with 0 overlaps; late-payment
scenario handled; Asia/Dubai boundary tests; RLS tests. Gate: client confirms seeded facility configuration.

## Phase 03 — Reception dashboard, CRM, memberships, academies — BUILT on the DEMO venue (D-045/046/048/052/053)
Resource calendar (Realtime), quick-book, check-in, customer search/profiles/notes/tags/consents/guardians, memberships & packages, wallet (ledger-ready stub until Phase 04 posts), academy contracts & schedules.
AC: reception walk-in flow ≤ 30 s in usability test with real staff; guardian/minor rules enforced.

## Phase 04 — Financial engine, payments, invoices, refunds, reconciliation, POS — BUILT on the DEMO venue without a provider (D-055, D-060); ledger postings, provider and accountant review pending
Ledger, documents, sequences, VAT, cash sessions, POS, products/inventory basics, refunds/credit notes, approvals,
gateway adapter (D-010 chosen provider, sandbox), reconciliation, exports.
AC: ledger balance property tests; accountant review of postings ⚖; sandbox end-to-end payment + refund; cash close with variance approval.

## Phase 05 — Public website & customer booking portal — PORTAL BUILT (D-064, D-065); public SEO site not built by owner choice (D-047)
SEO site (en/ar), availability, checkout with holds + hosted payment, account (bookings, invoices, wallet, family), GA4 consent-gated.
AC: E2E booking/payment/cancel in sandbox; Lighthouse ≥ 90 perf/a11y on mobile; legal pages approved ⚖.

## Phase 06 — Football games, events, tournaments, organizer portal — BUILT on the DEMO venue (D-050, D-051, D-061)
## Phase 07 — Gmail, WhatsApp, Resend, communications center (Trigger.dev adoption D-009) — BUILT: prepare + log desks (D-056, D-059) and Resend / WhatsApp Cloud API sending (D-066), dormant until keys + venue switch
## Phase 08 — Affiliates, commissions, partners, vouchers (L0 manual flows for ENTERTAINER/Playo/Esaad/Fazaa) — BUILT on the DEMO venue (D-058)
## Phase 09 — Al Wasl Intelligence, reporting, analytics — BUILT: revenue dashboard + financial reports (D-060), Al Wasl Intelligence (D-062/D-063)
## Phase 10 — Marketing automation, loyalty, retention, wallet passes, accounting sync — BUILT on the DEMO venue (D-056, D-059); wallet passes and accounting sync pending
## Phase 11 — Data migration, security hardening, performance, training, controlled launch
Each of Phases 06–11 receives a full task/AC breakdown in a decision record at its start, based on the then-current state.
Phase 11 gate: penetration test, restore drill, migration reconciliation sign-off, parallel run complete, written go-live authorization.
