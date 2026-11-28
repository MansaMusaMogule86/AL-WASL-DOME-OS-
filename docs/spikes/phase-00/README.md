# Phase 00 Design Spikes (throwaway)

These scripts are **evidence for design decisions**, not migrations. Do not copy them into `src/db/migrations`
without review; the real schema follows `docs/DATABASE_SCHEMA.md`. All fixture data is DEMO data.

| File | Proves |
|---|---|
| `spike_booking.sql` | Physical-unit model, composite tenant FKs, GiST exclusion constraint, hold expiry, slot alignment (D-002, D-013) |
| `tests_booking.sql` | 14 functional checks T1–T13 |
| `spike_rls.sql` + `tests_rls.sql` | RLS enforced for a privileged connection via `SET LOCAL ROLE authenticated` + `request.jwt.claims` (D-004) |

## Reproduce (PostgreSQL 16+, a throwaway local cluster)
```bash
psql "$URL" -f spike_booking.sql && psql "$URL" -f tests_booking.sql
psql "$URL" -f spike_rls.sql && psql "$URL" -f tests_rls.sql
# race test: launch N parallel `select spike.create_booking(...)` for the same window across
# PITCH-1/2/3 and FULL-DOME, then assert zero overlapping active allocations:
#   select count(*) from spike.booking_resource_allocations a join spike.booking_resource_allocations b
#     on a.physical_unit_id=b.physical_unit_id and a.booking_id<b.booking_id
#    and a.active and b.active and a.period && b.period;   -- expect 0
```

## Results recorded 2026-11-28 (PostgreSQL 16.15, Ubuntu)
- T1–T13 (14 checks): all PASS. Rejections arrive as SQLSTATE 23P01 (overlap), 23503 (cross-org FK),
  22023 (misaligned slot), P0002 (resource not in org).
- Race: 3 runs × 60 concurrent clients over one hour window → run 1 winner `FULL-DOME` only; runs 2–3 winners
  `PITCH-1, PITCH-2, PITCH-3` only; overlapping active allocations = 0 in every run.
- Re-run on a fresh cluster from the committed files: T1–T13 14/14 PASS; race 5 runs × 60 clients → winners
  `PITCH-1, PITCH-2, PITCH-3` each run; all 57 rejections per run were SQLSTATE 23P01 (`no_physical_overlap`);
  overlapping active allocations = 0. **Total: 8 runs, 480 concurrent attempts, 0 overlaps.**
- RLS: user A sees only org A rows (14 in first run incl. race bookings; 7 on clean re-run), user B only org B (1),
  no claims → 0 rows, role/claims reset after COMMIT.
- **Invalid run discarded (recorded for honesty):** one race attempt omitted `search_path`; all 60 calls failed with
  `relation "facility_resources" does not exist` — zero winners, which is a test error, not a pass. Lesson carried into
  the design: every DB function must pin `search_path` (`SET search_path = ...`) and/or schema-qualify objects.
- **Defect found and fixed:** after a `SET LOCAL` on `request.jwt.claims`, the GUC reads back as `''` (not NULL) in
  later transactions; casting `''::jsonb` raised an error instead of denying. Helper now uses
  `nullif(current_setting('request.jwt.claims', true), '')`. The committed `spike_rls.sql` contains the fixed form;
  production helpers must use it.
- Spike gap (to cover in Phase 02): the test exercises SQL-level functions only; HTTP-level idempotency, late-payment
  re-allocation and pg_cron sweep are not yet tested.
