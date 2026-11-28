# Booking Engine

The booking engine is the most critical subsystem. Its core invariant:

> **No two active allocations may occupy the same physical unit at overlapping times.**

This invariant is enforced by PostgreSQL, not by application code, Redis, or the UI.

## 1. Model (D-002, D-013, D-014)

- **Physical unit** — indivisible ground (IN-1, IN-2, IN-3, OUT-1, PARTY-1).
- **Facility resource** — what is sold (Pitch 1, Full Dome). Maps to 1..n physical units.
- **Booking** — a reservation of one resource for a half-open period `[start, end)`.
- **Allocation** — one row per physical unit consumed by a booking, carrying `period` and `active`.

```sql
constraint no_physical_overlap
  exclude using gist (physical_unit_id with =, period with &&) where (active)
```

Booking Full Dome inserts allocations for IN-1, IN-2, IN-3 → automatically conflicts with any active Pitch 1/2/3
allocation and vice versa. Maintenance blocks, academy sessions, events and external-channel (Playo) bookings use
the same path (`bookings.kind`) so everything that occupies ground competes under one constraint.

**Activation gate (B-02):** the Full Dome → IN-1..3 mapping is a hypothesis. It is seeded `inactive` until
management confirms the physical layout in writing (and whether any pitch remains usable during a full-dome booking,
e.g. partial dome configurations).

## 2. Evidence (Phase 00 spike, PostgreSQL 16.15)

Reproducible scripts: `docs/spikes/phase-00/`.

| Test | Expectation | Result |
|---|---|---|
| T1 book Pitch 1 18:00–19:00 GST | accepted | PASS |
| T2 Full Dome overlapping Pitch 1 | rejected 23P01 | PASS |
| T3 Pitch 2 same time | accepted | PASS |
| T4 adjacent `[19:00,20:00)` | accepted (half-open) | PASS |
| T5/T6 Full Dome booked; Pitch 3 inside it | accepted / rejected | PASS |
| T7 Outdoor during Full Dome | accepted | PASS |
| T8 misaligned 14:10 start | rejected 22023 | PASS |
| T9/T9b live hold blocks competitor | rejected 23P01 | PASS |
| T10 expired hold released, slot rebooked | accepted | PASS |
| T11 cross-org mapping | rejected 23503 (composite FK) | PASS |
| T12 inverted range | rejected | PASS |
| T13 org B books org A resource | rejected | PASS |
| Race: 8 runs × 60 concurrent clients (2 clusters), same hour, mixed Pitch 1/2/3/Full Dome | ≤1 winner per unit | one run: Full Dome only; seven runs: Pitch 1+2+3 only; every rejection 23P01; **0 overlaps in 480 attempts** |

## 3. State machines

### Booking
```
            ┌────────── expire (hold TTL) ──────────┐
            ▼                                        │
 [held] ──confirm(pay later / staff)──▶ [confirmed] ─┼─check_in──▶ [checked_in] ──▶ [completed]
   │                                       │         │
   └─start_payment──▶ [pending_payment] ───┤ payment_captured
                          │                │
                          └─payment_failed / TTL──▶ [expired]
 [confirmed] ──cancel──▶ [cancelled]        [confirmed] ──no-show mark (after end)──▶ [no_show]
```
- Allocations are `active` in `held, pending_payment, confirmed, checked_in`; deactivated on `cancelled, expired`.
  `completed`/`no_show` keep allocations active (history; past periods never block anything new).
- All transitions through one DB function `transition_booking(id, to, reason)` that validates the edge, writes
  `booking_status_history`, toggles allocations, and emits an outbox event — in one transaction.

### Payment (online)
`initiated → requires_action → authorized → captured → (partially_)refunded` · `failed` · `cancelled`.
### Refund
`requested → approved → submitted → succeeded | failed` (approval required above threshold, D-006).
### Game/event registration
`reserved → paid → checked_in` · `waitlisted → offered → reserved` · `cancelled` · `refunded`.

## 4. Failure & concurrency scenarios

| Scenario | Handling |
|---|---|
| Simultaneous requests for same slot | Exclusion constraint; loser receives 23P01 → mapped to `409 SLOT_UNAVAILABLE` with alternatives |
| Temporary holds | Online checkout creates `held` booking (TTL default 10 min, `organization_settings.hold_ttl_seconds`) |
| Hold expiration | Lazy deactivation inside conflicting transactions + `pg_cron` sweep every minute |
| Payment fails | Booking → `expired`; allocations released; customer may retry (new hold) |
| **Late payment confirmation** (webhook after hold expired) | Try to re-activate allocations in a transaction. If the slot is still free → confirm. If taken → payment flagged `orphaned`, **automatic refund workflow** created + staff alert. Never double-book |
| Recurring conflicts | Series materialization tests each occurrence; conflicts listed for staff resolution before commit (all-or-nothing default, or "skip conflicts" with explicit confirmation) |
| External reservation conflicts (Playo) | External bookings entered as `kind=external_channel` via reception or CSV import. If import conflicts with an existing booking → import row rejected and reported. No live sync is claimed (no verified API) |
| Staff override | Overrides never bypass the constraint. "Override" = cancel/move the conflicting booking with reason, permission `bookings.override`, audit log |
| Cancellation policy | Policy in settings (e.g. free until N hours before; fee bands). Fee computed by pure function, stored on cancellation, credit note/refund generated per FINANCIAL_ARCHITECTURE |
| Capacity limits | Games/events: `capacity` with row-lock on the game row (`SELECT … FOR UPDATE`) + check count < capacity in the same transaction |
| Duplicate requests | `idempotency_key` unique per org on bookings; API requires `Idempotency-Key` header on POST |
| Webhook retries | `webhook_events(provider, provider_event_id)` unique; handler idempotent |
| Transaction failure | All-or-nothing: booking, items, order, audit, outbox in one transaction; no partial bookings |
| Slot alignment | DB check aligned to resource `slot_minutes` (30 observed-by-report) relative to venue local time |
| Operating hours / closures | Validated in `create_booking` against `operating_hours` and `availability_rules` (business rule, not overlap) |

## 5. Availability read path

`GET /api/v1/availability?resource=…&date=YYYY-MM-DD` (date in Asia/Dubai) computes free slots =
operating hours − active allocations on mapped units − rules. Pure read; may be cached ≤30 s for public portal only.
Reception always reads live and subscribes to Supabase Realtime on `booking_resource_allocations` for the day.

## 6. Open questions
- B-02 physical layout (full dome ↔ pitches; party area sharing).
- Buffer/changeover time between bookings?
- Minimum/maximum booking durations per resource; are 30-minute bookings sold or only 60/90?
- Cancellation policy text and fee bands currently used.
- How Playo bookings currently reach reception (auto-sync? manual?).

## 7. As built — Phase 02 (2026-11-29)

Migrations `20261129000600_facilities.sql`, `…0700_bookings.sql`, `…0800_booking_functions.sql`.

- **Authority:** `app.booking_resource_allocations` with `EXCLUDE USING gist (physical_unit_id WITH =, period WITH &&) WHERE (active)`;
  allocation period = booking period + resource buffer.
- **Writes only via functions** (authenticated has SELECT only): `app.create_booking`, `app.transition_booking`,
  `app.move_booking`, `app.confirm_late_payment`, `app.preview_recurring`, `app.create_recurring`; reads
  `app.get_availability`, `app.quote_booking`.
- **Rules enforced in one transaction:** resource/facility/unit active; end > start; slot alignment in venue local time;
  min/max duration (not for maintenance); not in the past (override + reason); operating hours incl. overnight windows
  (not for maintenance); closures (not for maintenance); idempotency key; price snapshot per slot (customer kind requires a
  price); lazy expiry of stale holds on the same ground; per-unit advisory locks (D-038); allocation; items; status history
  (trigger); audit (trigger).
- **Holds:** `holdMinutes` 1–60 → `held` with `hold_expires_at`; expired lazily and by `pg_cron` every minute where
  available (`app_private.expire_holds`).
- **State machine:** held → confirmed | pending_payment | cancelled; pending_payment → confirmed | cancelled;
  confirmed → checked_in (≥ 30 min before start) | cancelled | no_show (after start) | completed (after start);
  checked_in → completed; expired → confirmed only via late payment (D-037). History is append-only.
- **Evidence:** `tests/db/booking-engine.test.ts` (34 tests incl. ported Phase 00 spike), `booking-race.test.ts`
  (240 concurrent, 0 overlaps, 0 deadlocks), `facility-config.test.ts`; E2E `tests/e2e/bookings-api.spec.ts`.
- **Open (B-02):** the real Al Wasl mapping. The template ships Full Dome as `inactive` until confirmed.
