# AL WASL DOME OS

Sports facility operating system for **Al Wasl Dome**, Dubai — developed by Mansas Moguls.

> Status: Phase 01 (foundation). See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Stack
Next.js 16 (App Router) · React 19 · TypeScript 6 (strict) · Tailwind CSS 4 · Radix UI · next-intl (English / Arabic RTL) ·
Supabase (PostgreSQL, Auth with TOTP MFA) · Drizzle ORM · PostgreSQL Row-Level Security · Vitest · Playwright · pnpm.

## Getting started (local)
```bash
pnpm install
supabase start                      # local Supabase stack (Docker) — applies supabase/migrations
cp .env.example .env.local          # fill values from `supabase status`
psql "$ADMIN_DATABASE_URL" -c "alter role app_server login password '<local-only password>'"
pnpm seed:demo                      # optional DEMO organization
pnpm dev
```
The app connects to PostgreSQL as `app_server`, which has no table privileges of its own; all access goes through
Row-Level Security as the signed-in user. Staff must enrol an authenticator app (MFA) before reaching the dashboard.

## Documentation
Architecture, decisions and phase gates live in [`docs/`](docs). Start with [`CLAUDE.md`](CLAUDE.md) and
[`docs/DECISIONS.md`](docs/DECISIONS.md).
