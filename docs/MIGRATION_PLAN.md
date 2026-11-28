# Data Migration Plan (Playo → AL WASL DOME OS)

Execution: Phase 11. Preparation tasks begin earlier (contract/data-access checks in Phase 03).

## 0. Authorization & ownership (prerequisites — blocker B-05)
1. Written confirmation from Al Wasl Dome management authorizing migration of its records.
2. Review of the Playo partner agreement: data ownership, export rights, notice period, termination terms ⚖.
3. Data obtained **only** via Playo's own export features or data provided by Playo on Al Wasl's request.
   No scraping, no automated console access, no credential sharing with this project.
4. Inventory which exports actually exist (screens reported: booking, financial, balance, cancellation, recharge,
   credit, add-on reports — export formats unknown).

## 1. Scope
Customers · bookings (historical + future) · memberships/packages · payments · invoices · outstanding balances ·
wallet/credits · staff (names/roles only; passwords never migrated — staff re-enrol with MFA) · academy contracts ·
pricing rules · historical report totals (for reconciliation).

## 2. Pipeline
```
Export files (CSV/XLSX) ─▶ secure upload (private bucket, encrypted, access-logged)
   ─▶ staging schema `import_<batch>` (raw, untyped)
   ─▶ validation & mapping (Zod + SQL checks) ─▶ issues report (row-level)
   ─▶ dry run into a disposable copy of the target DB ─▶ reconciliation report
   ─▶ sign-off by Al Wasl finance + management
   ─▶ production load (single transaction per entity class, `import_batch_id` on every row)
   ─▶ post-load reconciliation ─▶ parallel run ─▶ cutover
```

## 3. Validation & dedup
- Phone normalization to E.164 (+971 default) → duplicate candidates by phone/email/name similarity → staff review queue (no silent merges).
- Future bookings inserted through the booking engine → **conflicts surfaced, never overwritten**.
- Financial imports become opening balances (journal entry "Opening balance — migration batch X") rather than
  re-creating historical invoices, unless VAT records require document-level import ⚖.
- Wallet balances and outstanding balances imported per customer/academy with source evidence.

## 4. Reconciliation report (must match before sign-off)
Customer count; future booking count by resource/day; total wallet liability; total outstanding receivables by academy;
membership counts and remaining sessions; last-12-months revenue totals by month vs Playo reports (informational).

## 5. Rollback
Every imported row carries `import_batch_id`; rollback = delete by batch in reverse dependency order **before**
any new operational activity references them. After cutover, corrections are made forward (adjusting entries).

## 6. Cutover
1. Parallel run (≥ 2 weeks proposed): bookings entered in both systems, daily reconciliation.
2. Freeze window agreed; final delta import of future bookings.
3. Switch public booking links; inform customers (consented channels).
4. Keep Playo active (read-only/ channel as decided) until operational acceptance tests pass. **Do not disconnect early.**
5. Archive final Playo exports in encrypted storage for the retention period.
