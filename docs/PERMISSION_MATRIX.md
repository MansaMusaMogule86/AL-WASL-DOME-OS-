# Permission Matrix

Legend: **F** full (create/read/update/act) · **R** read · **O** own records only · **A** approve · **—** none ·
**MFA** requires AAL2 session. Permissions are data (`permissions` table); this matrix is the seed for system roles.
Organizations may later clone roles (Track B), never edit system templates.

Roles: PA platform admin (Mansas Moguls) · OW owner · MG manager · AC accountant · RC receptionist ·
OP operations · MK marketing · AU auditor · AR academy representative · GO game organizer · AF affiliate ·
PU partner user · CU customer · GU guardian.

| Permission group | PA | OW | MG | AC | RC | OP | MK | AU | AR | GO | AF | PU | CU | GU |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| platform.* (tenants, support access) | F MFA | — | — | — | — | — | — | — | — | — | — | — | — | — |
| organization.settings | R¹ | F MFA | R | R | — | — | — | R | — | — | — | — | — | — |
| staff.manage / roles.manage | R¹ | F MFA | F² | — | — | — | — | R | — | — | — | — | — | — |
| audit.read | R¹ | R | R | R | — | — | — | R | — | — | — | — | — | — |
| facilities / resources / mappings | R¹ | F MFA | F | R | R | F | R | R | — | — | — | — | — | — |
| pricing_rules | R¹ | F MFA | F | R | R | — | R | R | — | — | — | — | — | — |
| bookings.read | R¹ | F | F | R | F | F | R | R | O | O | — | O³ | O | O⁴ |
| bookings.create / modify / cancel | — | F | F | — | F | F⁵ | — | — | O⁶ | O⁶ | — | O³ | O | O⁴ |
| bookings.override (move conflicting) | — | F MFA | F MFA | — | — | — | — | — | — | — | — | — | — | — |
| operations.blocks (maintenance) | — | F | F | — | — | F | — | R | — | — | — | — | — | — |
| customers.read | R¹ | F | F | R | F | R | R⁷ | R | — | O⁸ | — | — | O | O⁴ |
| customers.manage / notes | — | F | F | — | F | — | — | — | — | — | — | — | O | O⁴ |
| customers.export | — | F MFA | — | — | — | — | — | — | — | — | — | — | O | O⁴ |
| consents.manage | — | F | F | — | F⁹ | — | R | R | — | — | — | — | O | O⁴ |
| memberships / packages | — | F | F | R | F | — | R | R | — | — | — | — | O | O⁴ |
| academies (contracts, schedules) | — | F | F | R | R | R | — | R | O | — | — | — | — | — |
| games / events / competitions | — | F | F | R | F | F | R | R | — | O | — | — | O | O⁴ |
| orders / POS sale | — | F | F | R | F | — | — | R | — | — | — | — | O | O⁴ |
| payments.collect (cash/card) | — | F | F | F | F | — | — | R | — | — | — | — | O | O⁴ |
| cash_session open/close | — | F | F | F | F | — | — | R | — | — | — | — | — | — |
| cash_variance.approve | — | A | A MFA | A MFA | — | — | — | R | — | — | — | — | — | — |
| invoices.issue | — | F | F | F MFA | F¹⁰ | — | — | R | O | — | — | O | O | O⁴ |
| credit_notes / refunds.request | — | F | F | F | F¹¹ | — | — | R | — | — | — | — | O¹² | O¹² |
| refunds.approve (above threshold) | — | A MFA | A MFA | A MFA | — | — | — | R | — | — | — | — | — | — |
| ledger / reconciliation | — | R | R | F MFA | — | — | — | R | — | — | — | — | — | — |
| finance.export | — | F MFA | — | F MFA | — | — | — | R | — | — | — | — | — | — |
| expenses | — | F | F | F | — | R | — | R | — | — | — | — | — | — |
| inventory / purchase orders | — | F | F | R | R | F | — | R | — | — | — | — | — | — |
| affiliates.manage / commissions | — | F | F | F | — | — | F | R | — | — | O | — | — | — |
| payouts.approve (two-person) | — | A MFA | — | A MFA | — | — | — | R | — | — | O¹³ | — | — | — |
| partners / offers / redemptions | — | F | F | R | F¹⁴ | — | F | R | — | — | — | O | — | — |
| communications (inbox, WhatsApp) | — | F | F | — | F | — | F | — | — | — | — | — | O | O⁴ |
| campaigns / automations | — | F | F | — | — | — | F | R | — | — | — | — | — | — |
| intelligence (AI) — finance tools | — | F | F | F | — | — | — | R | — | — | — | — | — | — |
| intelligence (AI) — ops/marketing tools | — | F | F | — | — | F | F | R | — | — | — | — | — | — |
| integrations.manage | R¹ | F MFA | — | — | — | — | — | R | — | — | — | — | — | — |

Notes:
1. Platform admin access to tenant data is **break-glass only**: time-boxed support grant created by the owner, audited.
2. Managers cannot grant `owner` or modify owner accounts.
3. Partner users see only bookings tagged with their partner channel.
4. Guardians act only for linked dependents.
5. Operations can create internal/maintenance bookings, not customer bookings (configurable).
6. Academy reps / organizers book only within their contract/allocation rules; payment rules apply.
7. Marketing sees segment-level data and consented contacts only; no notes, no financial detail.
8. Organizers see registrant names/contacts for their own games only, minimal fields.
9. Reception may record consent captured at desk; cannot bulk-edit.
10. Reception issues receipts/simplified invoices from POS only.
11. Reception may request refunds; execution above threshold requires approval.
12. Customers may request cancellation/refund per policy; staff/system executes.
13. Affiliates request payouts; cannot approve.
14. Reception records voucher redemptions at the desk.

Enforcement points per permission: Server Action/Route Handler (`authorize`), RLS policy (`has_permission`),
and UI (navigation only). Phase 01 test suite asserts the matrix: for every role × permission, an allowed and a
denied case at the DB (RLS) level.

## Phase 02 implementation (D-035)
Seeded permissions: `facilities.manage`, `pricing.manage`, `bookings.read`, `bookings.create`, `bookings.modify`,
`bookings.cancel`, `bookings.recurring`, `bookings.override`, `operations.blocks`.

| Permission | Owner | Manager | Accountant | Receptionist | Operations | Marketing | Auditor |
|---|---|---|---|---|---|---|---|
| bookings.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| bookings.create / modify / cancel | ✔ | ✔ | — | ✔ | — | — | — |
| bookings.recurring | ✔ | ✔ | — | — | — | — | — |
| bookings.override (past corrections, late payment) | ✔ | ✔ | — | — | — | — | — |
| operations.blocks (maintenance) | ✔ | ✔ | — | — | ✔ | — | — |
| facilities.manage | ✔ | ✔ | — | — | ✔ | — | — |
| pricing.manage | ✔ | ✔ | — | — | — | — | — |

All require an MFA (aal2) session, enforced in the database. Verified by `tests/db/permission-matrix.test.ts`
(every role × permission) and `tests/db/booking-engine.test.ts`.

## Phase 03 batch A — academies (D-045)

| Permission | Owner | Manager | Accountant | Receptionist | Operations | Marketing | Auditor |
|---|---|---|---|---|---|---|---|
| academies.read | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| academies.manage (create, edit, archive, restore, contacts, sources) | ✔ | ✔ | — | — | — | — | — |
| academies.export (MFA, audited) | ✔ | — | — | — | — | — | — |

Academy representatives (`academy_rep`) get no grants until the academy portal (batch D) links them to one academy.
Contract approval, pricing and financial permissions arrive with batches B/C. Verified by `tests/db/permission-matrix.test.ts`
and `tests/db/academies.test.ts`.

## Sports & events (D-050)

| Permission | OW | MG | AC | RC | OP | MK | AU |
|---|---|---|---|---|---|---|---|
| sports.read (games, teams, competitions, events, tickets, parties) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| sports.manage (create/run them; books pitches through the engine; ticket check-in) | ✔ | ✔ | — | ✔ | ✔ | — | — |

Seeded by migration 1500; `tests/db/permission-matrix.test.ts` keeps it equal to `src/modules/permissions/catalogue.ts`.
Organizer (GO) and customer portals from the main matrix row are not built yet.

## Organizer portal (D-051)

| Permission | GO (organizer) |
|---|---|
| organizer.portal — request games; register / check in / side / remove players and open/close registration of **own** games | ✔ MFA (aal2, D-053) |

Organizers cannot approve their own requests, cancel or complete games, or read bookings, prices, facility configuration,
other organizers' data or any staff page. Facility/pricing tables now require `dashboard.access` (staff only).

## Customers & memberships (D-052)

| Permission | OW | MG | AC | RC | OP | MK | AU |
|---|---|---|---|---|---|---|---|
| customers.read (profiles, history, memberships, cards, member desk lookup) | ✔ | ✔ | ✔ | ✔ | ✔ | — ⁷ | ✔ |
| customers.manage (create/edit/archive customers, consent) | ✔ | ✔ | — | ✔ | — | — | — |
| memberships.manage (plans, issue/cancel, link/block NFC cards, use/void perks) | ✔ | ✔ | — | ✔ | — | — | — |

⁷ Marketing receives segment-level, consented data only (a later reporting feature), never individual profiles.

Packages and guardians (D-053) use the same permissions as memberships: read with `customers.read`; sell/redeem/void/cancel
packages and manage package products with `memberships.manage`; add/unlink guardians with `customers.manage`.
