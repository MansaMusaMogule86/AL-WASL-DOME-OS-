# Risk Register

Likelihood/Impact: L/M/H. Owner: role responsible. Review every phase gate.

| ID | Risk | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| R-01 | Double booking from race conditions | L | H | DB exclusion constraint (D-002), proven in spike; race tests in CI | Tech lead |
| R-02 | Wrong physical model (full dome ≠ 3 pitches, party area shares space) | M | H | Layout is data (D-034); template ships Full Dome `inactive`; real import requires client sign-off. **Still open until B-02.** | Product / client |
| R-03 | RLS bypass via privileged ORM connection | M | H | `withRls` (D-004), RLS forced, DB-level authz tests; lint banning raw `db` in request code | Tech lead |
| R-04 | Cross-tenant data leakage (Track B) | L | H | Composite FKs + RLS + tests | Tech lead |
| R-05 | Financial misstatement (VAT, revenue recognition, wallet) | M | H | Ledger design + accountant review ⚖ before Phase 04 gate | Client accountant |
| R-06 | UAE e-invoicing mandate requires integration not yet planned | M | M | Early tax-advisor review; adapter slot in finance module | Client / advisor |
| R-07 | Data residency / PDPL non-compliance of chosen hosting/AI regions | M | H | Legal review (D-016) before production data | Client legal |
| R-08 | Playo data export unavailable or incomplete | M | H | Early export inventory; manual re-entry plan for future bookings; contract review | Client |
| R-09 | Switching disruption (staff adoption, customers used to Playo app) | M | H | Parallel run, staff training, keep Playo channel during transition | Client ops |
| R-10 | Loss of Playo marketplace demand after switch | M | M | Keep Playo as a channel (external bookings) until direct demand proven; measure channel mix | Client mgmt |
| R-11 | Partner APIs (ENTERTAINER, Playo, Esaad, Fazaa) unavailable | H | L | L0 manual workflows; no promises of live sync | Product |
| R-12 | Gmail restricted-scope verification blocks inbox feature | M | M | Prefer Workspace internal app; fall back to send-only + forwarding | Tech lead |
| R-13 | Payment late confirmations after hold expiry | M | M | Re-allocation attempt; auto-refund workflow; alerting | Tech lead |
| R-14 | TypeScript 7 tooling incompatibility | M | L | Phase 01 matrix; fallback 6.0.x (D-008) | Tech lead |
| R-15 | Drizzle 1.0 breaking changes later | M | L | Pin 0.45.x; planned upgrade window | Tech lead |
| R-16 | AI hallucinated financial answers | M | H | Tools-only numbers; renderer uses tool data; golden tests; definitions shown | Tech lead |
| R-17 | Prompt injection via customer emails/messages | M | M | Untrusted-content handling, drafts only, no write tools | Tech lead |
| R-18 | Vendor sprawl & cost creep | M | M | Deferred vendors (D-009), cost review per phase | Product |
| R-19 | Brand misuse (logo without authorization) | L | M | Provisional tokens; no logo recreation (D-015) | Product |
| R-20 | Single developer / key-person risk | M | H | Documentation-first, ADRs, CI, runbooks | Mansas Moguls |
| R-21 | Scope size (12 phases, 14 portals) vs. budget | H | H | Track A MVP = Phases 01–05; later phases re-prioritized with real usage data | Client + Mansas Moguls |
| R-22 | Minors' data mishandling | L | H | Guardian model, exclusions from marketing/AI, legal review ⚖ | Tech lead / legal |
| R-23 | Supabase pooler incompatibility with `SET LOCAL` pattern | L | M | **Closed 2026-11-28:** verified through real Supavisor (transaction mode); pipelining bug found and fixed (D-033) | Tech lead |
| R-24 | Auth E2E (sign-in, MFA enrolment, invitations) cannot run in the build sandbox; verified only in CI | M | M | **Closed 2026-11-28:** executed 19/19 on a real local Supabase stack | Tech lead |
| R-25 | Arabic UI copy written by engineering, not a native copywriter | M | M | Professional Arabic review before launch | Client |
| R-26 | Cache Components disabled for nonce CSP → every page server-rendered | L | L | Staff app is dynamic anyway; revisit for public site (Phase 05) | Tech lead |
| R-27 | GitHub Actions pinned by major tag, not commit SHA | L | M | Pin to SHAs + Dependabot for actions before production | Tech lead |
| R-28 | TypeScript held at 6.0.3 while 7.x is current | L | L | Re-run D-008 matrix when typescript-eslint supports 7 | Tech lead |
| R-30 | Password rotation of `app_server` rejected by pooler cache → app outage | M | M | Rotation runbook (SECURITY.md §14); test on the first hosted project | Tech lead |
| R-31 | No automatic CI on push (D-032) → an unverified change could be signed off | M | M | Gate requires committed `docs/verification/LAST_RUN.md` PASS for the signed-off commit; `pnpm verify --quick` before push; free options: public repo or self-hosted runner | Tech lead |
| R-32 | PostgreSQL exclusion constraints can deadlock under concurrent conflicting inserts | — | — | **Mitigated:** per-unit advisory locks (D-038); race test in every gate run | Tech lead |
| R-29 | Rate limiting falls back to per-instance memory if Upstash is not configured | M | M | Configure Upstash before production; Supabase Auth limits remain | Tech lead |

## Technical debt log
| ID | Debt | Phase to address |
|---|---|---|
| TD-01 | Phase 00 spike SQL is throwaway; Phase 02 re-implements bookings properly | 02 |
| TD-02 | Down-migrations not written (no production data yet; forward-only policy to be adopted before first real data) | 02 |
| TD-03 | Actions pinned by tag (R-27) — low impact while the workflow is manual-only (D-032) | 11 |
| TD-04 | Command palette lists pages + theme only; global search arrives with data modules | 03 |
| TD-05 | No org switcher UI (cookie supported; single organization in Track A) | 03 |
| TD-06 | `pnpm audit` blocks on high+ only; review moderate advisories monthly | ongoing |
