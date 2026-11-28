# AL WASL DOME OS

Sports facility operating system for **Al Wasl Dome**, Dubai — developed by Mansas Moguls.

> Status: Phase 01 (foundation). See [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Stack
Next.js 16 (App Router) · React 19 · TypeScript 6 (strict) · Tailwind CSS 4 · Radix UI · next-intl (English / Arabic RTL) ·
Supabase (PostgreSQL, Auth with TOTP MFA) · Drizzle ORM · PostgreSQL Row-Level Security · Vitest · Playwright · pnpm.

## Getting started (local — Windows, macOS, Linux)
Prerequisites: **Node 22**, **pnpm** (`npm i -g pnpm`), **Docker Desktop** (running).

```bash
pnpm install
pnpm local:setup     # starts local Supabase, writes .env.local, loads DEMO data, prints demo sign-ins
pnpm dev             # http://localhost:3000/en
```

- Sign in with a printed demo account (e.g. `demo.owner@example.com`). The first sign-in asks you to set up an
  authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) — staff accounts require two-factor.
- Re-running `pnpm local:setup -- --force` rewrites `.env.local` and prints **new** demo passwords.
- If you start the app without configuration, protected pages redirect to **/setup**, which lists what is missing.
- Everything is local: no hosted Supabase project, no real data. Stop it with `npx supabase@2.122.1 stop`.

The app connects to PostgreSQL as `app_server`, which has no table privileges of its own; all access goes through
Row-Level Security as the signed-in user.

## Documentation
Architecture, decisions and phase gates live in [`docs/`](docs). Start with [`CLAUDE.md`](CLAUDE.md) and
[`docs/DECISIONS.md`](docs/DECISIONS.md).
