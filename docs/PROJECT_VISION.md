# Project Vision — AL WASL DOME OS

## Mission

Give Al Wasl Dome (Dubai) a secure, owned operating system for its sports facility: bookings, customers, money,
partnerships, marketing and business intelligence — replacing reliance on a third-party partner console
(Playo Partner Console, reportedly ~AED 300/month; **figure reported by the client, not verified**).

The goal is not a Playo clone. It is control:

| Today (reported) | Target |
|---|---|
| Bookings and customer data held in a third-party console | Al Wasl owns its database, merchant accounts and exports |
| Reports limited to what the console offers | Ledger-backed finance, reconciliation, profitability per channel/resource |
| Marketplace channel mixes customer relationships with the platform | Direct CRM, consent-managed marketing, affiliate/organizer growth engine |
| Manual answers to management questions | "Al Wasl Intelligence": bilingual Q&A over audited, deterministic report functions |

## Strategic tracks

| Track | Description | Stance |
|---|---|---|
| **A** | Dedicated Al Wasl Dome management platform | **Build now. Priority.** |
| **B** | Reusable sports-facility SaaS for other UAE operators | **Prepare architecture only**: multi-tenant schema (`organization_id`, RLS), venue/resource abstraction, no hardcoded facility layout. No SaaS billing, self-serve onboarding or tenant admin UI until Track A is in production and a second operator is committed. |
| **C** | Consumer sports booking & community marketplace | **Defer.** Requires distribution and demand validation; competes directly with Playo and similar apps for consumers. |

## Business value hypotheses (to be measured, not assumed)

No Al Wasl revenue, occupancy or customer figures were provided. The following are **hypotheses** to be
validated with real data after migration:

1. Lower direct cost vs. console subscription and marketplace commissions on direct bookings.
2. Higher off-peak occupancy through targeted, consent-based promotions.
3. Faster reception workflow (target: walk-in booking + cash payment in under 30 seconds).
4. Recovered revenue from academies' outstanding balances via contract-linked invoicing.
5. New demand via organizers/affiliates with commission rules and fraud controls.
6. Accurate per-channel profitability (direct vs. Playo vs. ENTERTAINER vs. partners).

## Success measures (defined in Phase 11 baseline)

- Zero double-bookings (hard invariant, enforced by the database).
- Daily cashier reconciliation variance tracked and explained.
- 100% of financial mutations traceable through the ledger and audit log.
- Management questions answered with period, source and definitions.
- Measured occupancy and revenue per resource-hour vs. pre-migration baseline (baseline taken from authorized historical exports).

## Principles

Reliability over speed. Database-enforced invariants over application checks. Owned data. Bilingual by default.
Premium, fast, operator-focused UI. Honest status reporting.
