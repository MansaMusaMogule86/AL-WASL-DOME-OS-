# Project Status

_Last updated: 2026-11-28 (Phase 01 implementation)_

| Phase | Status |
|---|---|
| 00 Architecture & specification | **Approved** ("Go", 2026-11-28) |
| 01 Foundation | **Implemented — local gate passed; CI gate NOT YET MET (B-09: GitHub Actions jobs did not start)** |
| 02 Facilities, availability, booking engine | Not started — blocked on Phase 01 acceptance and B-02 |
| 03–11 | Not started |

## Phase 01 acceptance criteria (IMPLEMENTATION_ROADMAP.md)

| # | Criterion | Local result (this environment) | Needs CI |
|---|---|---|---|
| AC1 | install, build, lint, typecheck, unit, db, e2e pass | lint ✔ typecheck ✔ i18n ✔ unit 126/126 ✔ db 75/75 ✔ build ✔ e2e 14/14 ✔ (5 skipped: need Supabase) | full run incl. Supabase job |
| AC2 | Org A cannot read/write org B; DB denies without permission even if app check bypassed | ✔ tenant-isolation + permission-matrix (every role × permission) | re-run on real Supabase |
| AC3 | Composite FKs reject cross-org references | ✔ | — |
| AC4 | audit_logs UPDATE/DELETE rejected; membership/role changes audited | ✔ (also TRUNCATE; even the migration role) | — |
| AC5 | Staff without MFA cannot reach `/app/*`; sensitive routes need AAL2 | ✔ DB layer (aal1 → no rows/permissions); ✔ gate unit tests; ✔ unauthenticated E2E redirects | **real-auth journey only in CI** (R-24) |
| AC6 | Service-role key absent from client bundles | ✔ scanner + lint rule; both proven to fire on planted violations | — |
| AC7 | en/ar parity; RTL shell screenshot; axe no serious/critical | ✔ 159 keys parity; ✔ RTL + axe on public/auth pages | **RTL shell + axe on dashboard in CI** |
| AC8 | Money/date tests cover rounding and Asia/Dubai midnight | ✔ incl. exhaustive sweeps (0–100 000 fils, every hour of a year) | — |
| AC9 | No secrets in repo; `.env.example` complete | ✔ local review; gitleaks in CI | gitleaks |

## CI evidence
Run [#1](https://github.com/MansaMusaMogule86/AL-WASL-DOME-OS-/actions/runs/46176517180) on commit `ea1e081`:
**all jobs failed in ~2 s without being assigned a runner** (`runner_id: 0`, no logs, empty check output; `supabase`
skipped as dependent). The workflow parsed (4 jobs were created), so this is an account-level condition — typically an
Actions billing lock, spending limit or exhausted minutes for a private repository. **No test executed in CI; nothing is
claimed from CI.** Consequently AC5 (real-auth MFA journey), AC7 (RTL shell + axe on the dashboard), the real-Supabase
DB run and gitleaks remain **unverified** (B-09).

## Environment constraints encountered (honest record)
- Docker Hub rate-limited (429) and public.ecr.aws "data limit exceeded" → no local Supabase stack.
- Running a downloaded Supabase Auth binary locally was refused by the session's permission policy (unverified third-party
  executable). Not worked around.
- ui.shadcn.com registry blocked → components hand-authored (D-024).
- Consequence: real-auth E2E (sign-in → MFA enrol → invitation → role limits) is verified **only in CI**.

## Blockers
| ID | Blocker | Needed from | Blocks |
|---|---|---|---|
| B-01 | Playo screenshots not received | Client | Phase 02 design freeze |
| B-02 | Physical layout: Full Dome ↔ 3 indoor pitches? outdoor pitch count? party area sharing? | Client | **Phase 02** |
| B-03 | Official logo/brand guide + usage authorization | Client | Final visual design |
| B-04 | Payment provider + merchant accounts (D-010) | Client | Phase 04 |
| B-05 | Playo agreement review + export inventory | Client + legal | Phase 11 |
| B-06 | Hosting region + PDPL review (D-016) | Client legal | Any real data |
| B-07 | Accountant review (VAT, revenue recognition, wallet) | Client | Phase 04 |
| B-08 | Native Arabic review of UI copy (R-25) | Client | Launch |
| B-09 | GitHub Actions jobs not starting (account billing/limits) — check Settings → Billing & plans → Actions | Repo owner | **Phase 01 sign-off** |

## Next phase
Phase 02 (facilities, availability, booking engine) after Phase 01 sign-off and B-02.
