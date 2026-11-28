# CLAUDE.md — AL WASL DOME OS

Engineering guide for AI agents and humans working in this repository.
Developed by Mansas Moguls for Al Wasl Dome (Dubai, UAE).

## Current status

- **Phase:** 00 (Architecture & product specification) — complete, **awaiting review/approval**.
- **Application code:** none. This is a **new implementation** (repository was empty at Phase 00 start).
- **Do not begin Phase 01** until the decisions in `docs/DECISIONS.md` marked `PROPOSED` are approved.
- Live status: `docs/PROJECT_STATUS.md`.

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
2. One phase at a time. A phase is complete only when its acceptance tests pass **and were actually run**.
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
15. The AI assistant never executes free-form SQL; it calls whitelisted, typed, read-only report functions.

## Conventions (effective from Phase 01)

- Package manager: `pnpm`. Node 22 LTS.
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`.
- Modules live in `src/modules/<domain>/` with `server/` (actions, queries, services), `schemas.ts` (Zod), `components/`. Modules import each other only via their `index.ts` public surface.
- DB access from request context goes through `withRls(user, fn)` which runs inside a transaction with `SET LOCAL ROLE authenticated` and `request.jwt.claims` (verified in `docs/spikes/phase-00`).
- Commits: conventional commits (`feat(bookings): ...`).
- Every phase ends by updating `docs/PROJECT_STATUS.md` and relevant docs.

## Commands

None yet — the application is scaffolded in Phase 01. Phase 00 evidence can be reproduced with
`docs/spikes/phase-00/README.md`.
