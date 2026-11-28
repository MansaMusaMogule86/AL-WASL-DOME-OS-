# Project Scope & Product Requirements

## 1. Existing system analysis (Playo Partner Console)

### 1.1 Evidence status — IMPORTANT

The Phase 00 brief refers to "attached photographs" of the Playo Partner Console.
**No images were attached to the Phase 00 session.** Nothing below is directly observed.
Every item is classified as:

- **R — Reported**: stated in the brief.
- **A — Assumed**: inferred; must be confirmed.
- **O — Observed**: seen in a screenshot. *(None yet.)*

Absence from this list does **not** mean absence from Playo.

**Action (blocker B-01):** supply the screenshots, or a screen-share walkthrough, before Phase 02 design is frozen.

### 1.2 Reported capabilities

| Area | Capability | Status | Notes / questions |
|---|---|---|---|
| Bookings | Booking calendar | R | Indoor calendar reportedly shows **3 pitches, 30-minute intervals** |
| Bookings | Bulk bookings | R | Unknown: does bulk = multi-slot single customer, or recurring? |
| Bookings | Booking search | R | Search fields unknown |
| Bookings | Availability synchronization | R | Unknown direction (Playo ⇄ ?). No public API verified |
| CRM | Customer CRM, Members | R | Fields and dedup rules unknown |
| CRM | Membership packages | R | Unknown: session-count vs. time-based vs. credit-based |
| Commerce | Coupons | R | Rules (min spend, per-user limit) unknown |
| Commerce | Add-ons | R | e.g. equipment/referee — catalogue unknown |
| Commerce | Events and passes | R | |
| Pricing | Pricing configuration | R | Unknown: per slot/day/peak; per-resource |
| Staff | Staff management | R | Role granularity unknown |
| Reports | Financial, Booking, Balance, Cancellation, Recharge, Credit, Add-on reports; Facility utilization | R | "Recharge"/"Credit" imply a **stored-value wallet** — A |

### 1.3 Reported facility categories

| Category | Status | Open questions |
|---|---|---|
| Football Indoor 6-a-side (3 pitches) | R | Exact pitch names/IDs |
| Football Indoor Full Dome 9-a-side | R | **Does the full dome physically occupy all three 6-a-side pitches?** (A — modelled so, not activated until confirmed — B-02) |
| Football Outdoor 5-a-side | R | Number of outdoor pitches unknown |
| Fun Sports Party Area | R | Does it share space/staff with any pitch? Bookable by slot or by package? |

### 1.4 Likely limitations of the current setup (A — to validate with staff interviews)

- Customer relationship partly mediated by a marketplace; limited control of marketing consent/data export.
- Finance reports are operational summaries, not a double-entry ledger; reconciliation with bank/gateway likely manual.
- No first-class academy contracts / outstanding-balance invoicing (unknown).
- No affiliate/organizer commission engine (unknown).
- No partner channel profitability (ENTERTAINER/Esaad/Fazaa) (unknown).

### 1.5 Opportunities

Direct booking funnel with owned payments; reception speed; academy billing; organizer-led games;
channel profitability; consent-based reactivation; AI Q&A for management.

## 2. Product requirements (summary)

Full module list is in the Phase 00 brief; this section fixes **scope boundaries and priorities**.

### Must (Track A MVP, Phases 01–05)
- Org/venue/staff/RBAC/audit; staff MFA.
- Resource model, operating hours, pricing rules, blocks, holds, bookings (single, full-dome, recurring, bulk), cancellations with policy.
- Reception dashboard: calendar, walk-in booking, customer lookup, cash/card capture, receipts.
- CRM: customers, contacts, notes, tags, consents, guardians, memberships/packages, customer credit (wallet).
- Academies: contracts, recurring schedules, invoicing, balances.
- Finance: orders, invoices, payments, allocations, refunds, credit notes, cash sessions, ledger, VAT configuration, exports.
- Online booking portal with payment gateway (provider TBD — D-010).
- English + Arabic (RTL), AED, Asia/Dubai.

### Should (Phases 06–09)
Games/organizers, events, tournaments/leagues; communications (Gmail/Resend/WhatsApp); affiliates and partner vouchers; AI intelligence.

### Could (Phase 10+)
Marketing automations, loyalty, Wallet passes, accounting sync (Zoho Books/Xero), Meta CAPI.

### Won't (now)
SaaS billing/tenant self-onboarding (Track B), consumer marketplace (Track C), native mobile apps
(responsive PWA first), live Playo/ENTERTAINER API sync (no verified API).

## 3. Non-functional requirements

| NFR | Target |
|---|---|
| Booking integrity | Zero overlapping physical allocations — DB-enforced |
| Availability | 99.9% monthly for booking/reception paths (subject to hosting SLA) |
| Reception latency | p95 < 300 ms for availability query; booking commit < 500 ms |
| Security | OWASP ASVS L2 as reference; RLS forced on all tenant tables |
| Audit | All financial/privileged mutations audited, append-only |
| Localization | 100% UI strings in en + ar; RTL layout tested in E2E |
| Data ownership | Full export (CSV/Excel) of all tenant data by owner role |
| Recovery | RPO ≤ 24 h on base plan (PITR if approved: minutes); RTO ≤ 4 h |
