# Internal API Contracts

Versioned REST under `/api/v1`, documented with OpenAPI 3.1 generated from Zod schemas (Phase 01 selects the
generator after a compatibility check with Zod 4). Server Actions are used for in-app forms; REST exists for the
customer portal, partners, mobile/PWA and integrations. Both call the same module services.

## Conventions
- JSON, `camelCase` fields; money as `{ "amountMinor": 31500, "currency": "AED" }` (integers only).
- Timestamps ISO 8601 UTC (`2026-12-01T14:00:00Z`); business dates as `YYYY-MM-DD` interpreted in Asia/Dubai.
- Auth: Supabase session cookie (first-party) or `Authorization: Bearer <api key>` (partners; hashed at rest, scoped, per-org).
- `Idempotency-Key` header **required** on all POSTs that create bookings, orders, payments or refunds.
- Errors (RFC 9457 problem+json):
  `{ "type": "https://docs.alwasl.example/errors/slot-unavailable", "title": "...", "status": 409, "code": "SLOT_UNAVAILABLE", "detail": "...", "traceId": "..." }`
  *(domain placeholder — real docs domain to be chosen)*.
- Pagination: cursor-based `?cursor=&limit=` (max 100).
- Locale: `Accept-Language: en|ar` for localized messages.
- Rate limits: per IP and per actor (Upstash); `429` with `Retry-After`.

## Error codes (initial)
`UNAUTHENTICATED 401`, `FORBIDDEN 403`, `MFA_REQUIRED 403`, `NOT_FOUND 404`, `VALIDATION_FAILED 422`,
`SLOT_UNAVAILABLE 409`, `HOLD_EXPIRED 409`, `IDEMPOTENCY_CONFLICT 409`, `OUTSIDE_OPERATING_HOURS 422`,
`MISALIGNED_SLOT 422`, `PAYMENT_REQUIRED 402`, `RATE_LIMITED 429`, `INTERNAL 500`.

## Phase 02 endpoints (first contract set)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/api/v1/venues/{venueId}/resources` | public (online-bookable) / staff | |
| GET | `/api/v1/availability?resourceId&date` | public | free slots + price snapshot |
| POST | `/api/v1/bookings/holds` | customer / staff | body `{resourceId, start, end}` → held booking + `expiresAt` |
| POST | `/api/v1/bookings` | `bookings.create` | reception direct confirm |
| POST | `/api/v1/bookings/{id}/confirm` | system/staff | |
| POST | `/api/v1/bookings/{id}/cancel` | owner of booking / `bookings.cancel` | reason required for staff |
| POST | `/api/v1/bookings/{id}/move` | `bookings.modify` | atomic cancel+create in one tx |
| GET | `/api/v1/bookings?from&to&resourceId&status&customerId` | `bookings.read` | |
| POST | `/api/v1/recurring-bookings/preview` | `bookings.recurring` | returns occurrences + conflicts, no writes |
| POST | `/api/v1/recurring-bookings` | `bookings.recurring` | all-or-nothing unless `skipConflicts=true` |
| POST | `/api/v1/blocks` | `operations.blocks` | maintenance block (kind=maintenance) |

## Webhook ingress contract (all providers)
1. Read raw body; verify signature with provider-documented method; reject 400 on failure (logged, not processed).
2. Insert `webhook_events (provider, provider_event_id)` — unique; duplicate → return 200 immediately.
3. Return 2xx quickly; processing by outbox/worker; handler idempotent.
4. Never trust payload amounts without re-fetching the object from the provider API where the provider supports it.

## As built — Phase 02 (2026-11-29)

OpenAPI 3.1 is generated from the request Zod schemas: `GET /api/v1/openapi.json` (`src/modules/bookings/openapi.ts`).
Authentication: Supabase session cookie, staff role, **aal2 (MFA)**; mutations require a same-origin `Origin` header
(CSRF) and are rate limited. Permission per route is checked in the app and again by the database.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/api/v1/resources` | bookings.read | resources + facility + unit codes |
| GET | `/api/v1/availability?resourceId&date&channel` | bookings.read | slot grid for a business date (Asia/Dubai); status `available/booked/closed/past/unavailable`; price per slot |
| GET | `/api/v1/bookings?from&to[&resourceId&status]` | bookings.read | ≤ 31 days |
| POST | `/api/v1/bookings` | bookings.create | **Idempotency-Key required**; `holdMinutes` creates a hold; 201 + Location |
| GET | `/api/v1/bookings/{id}` | bookings.read | |
| POST | `/api/v1/bookings/{id}/transition` | per transition (DB) | `confirmed`, `pending_payment`, `cancelled` (reason), `checked_in`, `completed`, `no_show` |
| POST | `/api/v1/bookings/{id}/move` | bookings.modify | atomic; reason required |
| POST | `/api/v1/bookings/{id}/late-payment` | bookings.override | 200 `confirmed` or 409 `slot_unavailable` (refund) |
| POST | `/api/v1/blocks` | operations.blocks | maintenance block; Idempotency-Key; reason |
| POST | `/api/v1/recurring-bookings/preview` | bookings.recurring | no writes |
| POST | `/api/v1/recurring-bookings` | bookings.recurring | all-or-nothing unless `skipConflicts` |

Problem codes: `UNAUTHENTICATED 401`, `MFA_REQUIRED 403`, `FORBIDDEN 403`, `CSRF 403`, `RATE_LIMITED 429`, `NOT_FOUND 404`,
`INVALID_JSON 400`, `IDEMPOTENCY_KEY_REQUIRED 400`, `VALIDATION_FAILED 422`, `SLOT_UNAVAILABLE 409`, `MISALIGNED_SLOT 422`,
`OUTSIDE_OPERATING_HOURS 422`, `CLOSED 409`, `IN_PAST 422`, `INVALID_DURATION 422`, `RESOURCE_UNAVAILABLE 409`,
`NO_PRICE 422`, `INVALID_TRANSITION 409`, `IDEMPOTENCY_CONFLICT 409`, `RECURRING_CONFLICT 409`, `REASON_REQUIRED 422`,
`INTERNAL 500`. Money: `{ "amountMinor": "30000", "currency": "AED" }` (string integers).

Deviations from the Phase 00 contract: holds use `POST /bookings` with `holdMinutes` (no separate `/bookings/holds`);
status changes use one `/transition` endpoint (no separate `/confirm`, `/cancel`). Partner API keys: not yet (Phase 08).
