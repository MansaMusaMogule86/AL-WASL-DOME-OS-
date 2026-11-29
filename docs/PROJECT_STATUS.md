# Project Status

_Last updated: 2026-11-29 (batch A delivered; Phase 02 awaiting B-02 for sign-off)_

| Phase | Status |
|---|---|
| 00 Architecture & specification | **Approved** ("Go", 2026-11-28) |
| 01 Foundation | **COMPLETE — gate PASS (`docs/verification/LAST_RUN.md`, commit `6c98aad`). Awaiting client sign-off.** |
| 02 Facilities, availability, booking engine | **IMPLEMENTED — gate PASS (`pnpm verify`, commit `db723c7`). Sign-off requires the client-confirmed facility layout (B-02, D-034).** |
| Batch A — shell, navigation registry, owner overview | **IMPLEMENTED (uncommitted working tree, 2026-11-29)** — D-041, D-042. Not yet through a full `pnpm verify` gate |
| Academy batch A — directory, contacts, verification, profiles | **IMPLEMENTED (uncommitted, 2026-11-29)** — D-045, migration 0900. Batches B–D gated (see roadmap) |
| 03–11 | Otherwise not started. Affiliate engine specified (`AFFILIATE_COMMISSION_SPEC.md`, D-043). Execution order: IMPLEMENTATION_ROADMAP.md |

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
