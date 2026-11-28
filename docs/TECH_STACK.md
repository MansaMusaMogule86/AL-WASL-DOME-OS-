# Technology Stack & Compatibility Assessment

Versions below were **queried from the npm registry on 2026-11-28** (`npm view <pkg> version license`).
They are the registry `latest` tags, not yet installed or build-tested together. Phase 01 task P01-T01
locks exact versions after a real install + build + test.

Local toolchain in the dev container: Node 22.23.5, npm 10.9.9, pnpm 10.28.0 (registry latest pnpm: 12.23.0), PostgreSQL 16.15, Docker present.

## 1. Baseline stack and verdicts

| Layer | Package | Registry latest | License | Verdict |
|---|---|---|---|---|
| Framework | next | 16.4.6 (published 2026-11-09) | MIT | **Adopt.** Peer: react ^18.2 \|\| ^19 |
| UI runtime | react / react-dom | 19.3.1 | MIT | Adopt |
| Language | typescript | 7.0.2 (native compiler; 6.0.3 is prior line) | Apache-2.0 | **Verify in Phase 01** — see risk T-01 |
| Styling | tailwindcss | 4.3.5 | MIT | Adopt (v4 CSS-first config; logical properties for RTL) |
| Components | shadcn (CLI) | 4.23.1 | MIT | Adopt — code is copied into repo, no runtime lock-in |
| Primitives | @radix-ui/* (e.g. react-dialog 1.3.1) | — | MIT | Adopt (via shadcn) |
| Icons | lucide-react | 1.83.0 | ISC | Adopt |
| Charts | recharts | 3.11.2 | MIT | Adopt; peer react ≥16.8 incl. 19 |
| Tables | @tanstack/react-table | 9.3.1 | MIT | Adopt; **v9 is a major** — verify shadcn data-table examples target v9 |
| Forms | react-hook-form | 7.92.0 | MIT | Adopt |
| Validation | zod | 4.6.7 | MIT | Adopt (v4) — confirm @hookform/resolvers support in Phase 01 |
| DB | PostgreSQL (Supabase-managed) | 15/17 per Supabase project | PostgreSQL | Adopt. Spike run on PG 16.15 |
| BaaS | @supabase/supabase-js 2.119.2, @supabase/ssr 0.12.7 | | MIT | Adopt for Auth, Storage, Realtime |
| ORM | drizzle-orm 0.45.4 / drizzle-kit 0.31.11 | `latest`; 1.0.0 is **rc** | Apache-2.0 / MIT | **Adopt 0.45.x pinned** (D-007). Plan 1.0 upgrade post-GA |
| SQL driver | postgres (postgres.js) | 4.1.1 | Unlicense | Adopt (Drizzle driver) |
| Rate limiting | @upstash/redis 1.41.1, @upstash/ratelimit 2.2.3 | | MIT | Adopt **for rate limiting only** (D-003) |
| Jobs | @trigger.dev/sdk | 4.8.10 | MIT (SDK) | **Defer to Phase 07** (D-009) |
| AI | openai | 7.65.0 | Apache-2.0 | Adopt behind provider adapter (D-011) |
| Email (tx) | resend | 6.41.0 | MIT | Adopt Phase 07 |
| i18n | next-intl | 4.16.2 | MIT | Adopt; peer next ^12–^16 ✔ |
| Errors | @sentry/nextjs | 11.20.0 | MIT | Adopt; uses OpenTelemetry internally |
| Tracing | @opentelemetry/api | 1.10.0 | Apache-2.0 | Adopt (Next peer ^1.1) |
| Unit tests | vitest | 5.1.2 | MIT | Adopt |
| E2E | @playwright/test | 1.65.1 | Apache-2.0 | Adopt (Next peer ^1.51.1 ✔) |
| Payments | stripe 23.2.0 / Tap Payments (REST) | | MIT / n.a. | **Decision pending** (D-010) |
| CI | GitHub Actions | | | Adopt |
| Hosting | Vercel | | | Adopt, region decision D-016 |

## 2. Challenges to the baseline (rule 18)

1. **TypeScript 7 (native) — risk, not rejection.** TS 7 is the new Go-based compiler. Tooling that imports the
   TypeScript compiler API (typescript-eslint, some codegen, drizzle-kit, Next's type-check step) may lag.
   Phase 01 runs a real build/lint/typecheck matrix; if anything fails, pin `typescript@6.0.x` and record why.
2. **Drizzle + Supabase RLS.** Drizzle connects as a privileged Postgres role, which **bypasses RLS** by default.
   Without mitigation, RLS would be decorative. Mitigation verified in the Phase 00 spike: every request-scoped
   query runs inside a transaction with `SET LOCAL ROLE authenticated` and `SET LOCAL request.jwt.claims`.
   See D-004.
3. **Trigger.dev too early.** Phases 01–05 only need: hold expiry (handled lazily in-transaction + a periodic sweep),
   outbox dispatch, and scheduled reports. Postgres `pg_cron` (available on Supabase) + Vercel Cron + a
   transactional outbox cover these with no extra vendor. Trigger.dev becomes worthwhile for multi-step,
   retrying workflows (communications, campaigns, AI summarisation). D-009.
4. **Upstash Redis scope.** Booking availability must not depend on Redis (rule). Redis is used only for
   rate limiting and optional short-lived caching of *public* availability views. If cost/vendor count matters,
   rate limiting can fall back to Postgres; Redis is cheap and well-suited, so it stays.
5. **Two payment gateways.** Integrating both Tap and Stripe doubles PCI scope, reconciliation logic and testing.
   Build one `PaymentProvider` adapter interface; implement **one** provider for launch. D-010.
6. **OpenAI as the only LLM.** Keep the baseline but isolate behind an `LlmProvider` interface so the provider
   can change on cost, Arabic quality or data-processing terms. Data-residency/processing terms require review. D-011.
7. **Monorepo tooling.** No Turborepo/Nx: a single Next.js app with strict internal module boundaries
   (modular monolith, D-001). Extract packages only when Track B demands it.

## 3. Licensing

All adopted JS packages are permissive (MIT / Apache-2.0 / ISC / Unlicense). No copyleft runtime dependencies.
Supabase, Vercel, Upstash, Sentry, Resend, OpenAI, Meta, Google and payment providers are **commercial services**
governed by their terms — reviewed in `docs/OPERATING_COSTS.md` and `docs/INTEGRATIONS.md`.
Fonts (D-015) must have licenses permitting web embedding (e.g. SIL OFL).

## 4. Version policy

- Exact versions pinned in `package.json`; `pnpm-lock.yaml` committed.
- Renovate/Dependabot weekly, grouped; majors require a decision record.
- No package adopted with a release younger than 14 days unless it is a security fix.
