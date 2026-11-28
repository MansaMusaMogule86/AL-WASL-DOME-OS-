# Architecture

## 1. Style: modular monolith (D-001)

One Next.js App Router application, one PostgreSQL database, strict internal module boundaries.

```
                ┌──────────────────────────── Vercel ─────────────────────────────┐
 Browser ──────▶│ Next.js 16 (App Router, RSC, Server Actions, Route Handlers)    │
 (en/ar, RTL)   │  src/app/*  ──▶ src/modules/<domain>/server/*  ──▶ src/db       │
                │  /api/v1/*  (versioned REST, OpenAPI)                           │
 Providers ────▶│  /api/webhooks/<provider>  (verify ▶ store webhook_events ▶ 200)│
                └───────────────┬──────────────────────────┬──────────────────────┘
                                │ postgres.js (pooled)     │ supabase-js (Auth/Storage/Realtime)
                        ┌───────▼──────────────────────────▼───────┐
                        │ Supabase: PostgreSQL + RLS + pg_cron      │
                        │  exclusion constraints, ledger triggers,  │
                        │  outbox_events, audit_logs                │
                        └───────┬───────────────────────────────────┘
                                │ outbox dispatcher (Vercel Cron → Phase 07: Trigger.dev)
                                ▼
                 Resend · WhatsApp Cloud API · Gmail API · Payment gateway · OpenAI
 Upstash Redis: rate limiting only.   Sentry + OpenTelemetry: errors/traces.
```

### Request data path
1. Middleware: locale negotiation, Supabase session refresh, security headers, rate limit (Upstash).
2. Server Component / Server Action / Route Handler resolves `ActorContext {userId, organizationId, roles, permissions}`.
3. `authorize(actor, 'bookings.create')` — application RBAC (first gate).
4. `withRls(actor, tx => ...)` — transaction with `SET LOCAL ROLE authenticated` + JWT claims; **RLS is the second gate**.
5. Domain service performs mutation, writes `audit_logs` and `outbox_events` in the **same transaction**.
6. Commit → response. Side effects (email, WhatsApp, webhooks out) happen asynchronously from the outbox.

### Privileged paths
Webhooks and jobs use a dedicated server-only DB role (not `postgres`, not the browser key) and must
pass `organization_id` explicitly; helper `withServiceScope(orgId, fn)` sets claims so RLS still applies
where policies allow the `service_worker` role.

## 2. Module boundaries

Each module under `src/modules/<domain>/` exposes only `index.ts` (public API: service functions, types, Zod schemas).
Cross-module calls go through these public APIs; no module imports another module's tables directly except via
read-model queries declared in `src/db/queries`.

| Module | Owns tables (summary) | Depends on |
|---|---|---|
| organizations | organizations, venues, organization_settings | — |
| authentication | profiles (mirrors auth.users) | organizations |
| permissions | roles, permissions, role_permissions, organization_members, staff_profiles | organizations |
| facilities | sports, facilities, physical_units, facility_resources, mappings, operating_hours | organizations |
| availability | availability_rules, pricing_rules, availability read models | facilities |
| bookings | bookings, booking_items, allocations, participants, recurring_bookings, status history, waitlists | facilities, availability, customers, finance (order creation) |
| customers | customers, contacts, notes, tags, consents, guardians | organizations |
| memberships | membership_plans, memberships, usage, loyalty_* , wallet | customers, finance |
| academies | academies, contacts, contracts, schedules, sessions | customers, bookings, finance |
| games / tournaments / events | games…, tournaments…, events… | bookings, customers, finance |
| finance | orders, invoices, credit_notes, ledger, tax_rates, cash registers, expenses, settlements | organizations |
| payments | payments, payment_attempts, allocations, refunds | finance |
| inventory | products, inventory_*, rentals, suppliers, purchase_orders | finance |
| affiliates / partners | affiliates…, partners…, external_booking_mappings | bookings, finance |
| communications / marketing / automations | conversations, messages, templates, campaigns, coupons, automation_* | customers |
| reporting / intelligence | report_definitions, scheduled_reports, ai_* | read models over all |

Domain events (`booking.confirmed`, `payment.captured`, `invoice.issued`, …) are written to `outbox_events`.
Consumers are idempotent (keyed by event id).

## 3. Portals and route map

Route groups map to portals; authorization is enforced server-side per route and again by RLS.

| Portal | Route prefix | Primary roles |
|---|---|---|
| Public website | `/[locale]` (`(public)`) | anonymous |
| Auth | `/[locale]/(auth)/sign-in`, `/sign-up`, `/mfa`, `/reset` | all |
| Customer booking portal | `/[locale]/book`, `/book/[resource]`, `/checkout/[orderId]` | anonymous → customer |
| Customer account | `/[locale]/account/*` (bookings, memberships, wallet, family, consents, invoices) | customer, guardian |
| Reception dashboard | `/[locale]/app/reception` (calendar, quick-book, check-in, POS, cash session) | receptionist, manager |
| Management dashboard | `/[locale]/app/overview`, `/app/bookings`, `/app/customers`, `/app/pricing`, `/app/staff` | owner, manager |
| Finance dashboard | `/[locale]/app/finance/*` (invoices, payments, refunds, reconciliation, ledger, exports) | accountant, owner |
| Operations dashboard | `/[locale]/app/operations/*` (blocks, maintenance, inventory, rentals) | operations, manager |
| Academy portal | `/[locale]/academy/*` | academy representative |
| Organizer portal | `/[locale]/organizer/*` | game organizer |
| Affiliate portal | `/[locale]/affiliate/*` | affiliate |
| Partner portal | `/[locale]/partner/*` | partner user |
| AI workspace | `/[locale]/app/intelligence` | owner, manager, accountant (scoped tools) |
| Platform admin | `/[locale]/platform/*` | platform_admin only (Mansas Moguls), MFA + IP allow-list |
| REST API | `/api/v1/*` | API keys / session; OpenAPI at `/api/v1/openapi.json` |
| Webhooks | `/api/webhooks/{stripe,tap,resend,whatsapp,gmail}` | provider signatures |

## 4. Repository structure (to be created in Phase 01 — only folders with real content)

```
CLAUDE.md
src/
  app/[locale]/(public)|(auth)|(customer)|(dashboard)|(partner)/   api/v1/  api/webhooks/
  modules/<domain>/{index.ts, schemas.ts, server/, components/}
  integrations/<provider>/{adapter.ts, contract.ts, mock.ts}
  components/{ui, dashboard, calendar, charts, forms, shared}
  db/{schema/, migrations/, queries/, seeds/demo/}
  lib/{auth, security, validation, money, dates, observability}
  jobs/   i18n/{en.json, ar.json}   types/   config/
tests/{unit, integration, e2e, security, db}
docs/   public/branding/   .github/workflows/
```

Structural adaptation vs. the brief: `db/seeds/demo/` (demo data isolated by path and `is_demo`),
`tests/db/` for pgTAP-style RLS and constraint tests, `integrations/*/mock.ts` for contract mocks.

## 5. Multi-tenancy (Track B readiness)

- Every tenant row: `organization_id uuid not null`.
- Composite FKs `(organization_id, x_id)` → `(organization_id, id)` make cross-organization references
  **impossible at the database level** (verified, spike T11).
- RLS **forced** on every tenant table; policies use `is_member(organization_id)` / `has_permission(org, perm)`.
- No facility layout is hardcoded: Al Wasl's 3 pitches + full dome are **seed configuration**, not code.

## 6. Time, money, locale

- `timestamptz` UTC; business day = `(ts AT TIME ZONE 'Asia/Dubai')::date`. UAE has no DST today; still always
  use the named zone, never a fixed offset.
- Money: `bigint` minor units + `char(3)` currency; `lib/money` provides integer-only arithmetic and formatting
  (`Intl.NumberFormat('ar-AE'|'en-AE', {currency:'AED'})`).
- Locales `en`, `ar`; `dir="rtl"` for Arabic; Tailwind logical properties (`ms-*`, `pe-*`).
