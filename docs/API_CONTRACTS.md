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
