# Affiliate & Commission Engine — Specification and Migration Plan

**Status:** implemented as an L0 adaptation (D-058, migrations 2300–2350); this document remains the target design. Execution = batch **E**
(roadmap Phase 08, pulled ahead of Phases 06–07). ⚖ marks items needing the owner's / accountant's decision before
the migration is finalised. Reconciled against `DATABASE_SCHEMA.md` §1 and §4, `FINANCIAL_ARCHITECTURE.md`,
`BUSINESS_RULES.md` BR-70, `PERMISSION_MATRIX.md` and `SECURITY.md`.

## 1. Scope
First-class business domain: affiliate onboarding, attribution, versioned commission rules, an auditable commission
ledger, payouts with two-person approval, and a separate affiliate portal. **No real payout is ever executed
automatically**; "paid" is recorded after a human-approved transfer (bank/gateway payouts are out of scope until a
provider is chosen, D-010).

## 2. Hard dependencies (why this is not migrated now)
| Dependency | Why | Phase |
|---|---|---|
| `customers` + `bookings.customer_id` | attribution binds to a customer, first-booking rules need customer history | 03 |
| `payments`, `refunds`, `invoices`, ledger | the eligible revenue base is *collected, non-refunded, net of VAT* money; reversals follow refunds | 04 |
| `document_sequences` | affiliate statements and payout references are numbered documents | 04 |
| Accountant review (B-07) | VAT on commissions, revenue base, payout tax treatment ⚖ | 04 |

## 3. Reconciliation with the existing schema plan
| Brief entity | Existing plan (DATABASE_SCHEMA §4) | Decision |
|---|---|---|
| affiliates | `affiliates` | keep; add `category`, `status`, `profile_id` |
| affiliate_applications | — | **add** (applicant may have no account yet) |
| affiliate_agreements | — | **add** (versioned, signed terms; references commission rule set) |
| affiliate_links | `affiliate_links` | keep; code + campaign + optional QR (QR is rendered from the URL, not stored) |
| affiliate_clicks | `affiliate_clicks` (hashed IP, monthly partitions, 13-month retention) | keep |
| referral_attributions | `referral_attributions` | keep |
| commission_rules + commission_rule_versions | `commission_rules` | **split**: rules are identities, versions are immutable rows; commissions reference a version |
| commissions | `commissions` (state machine) | keep |
| commission_adjustments | `commission_adjustments` | keep (append-only) |
| payout_requests / payouts | both (DATABASE_SCHEMA §1: request ≠ payout) | keep |
| payout_items | — | **add**: one row per commission in a payout; unique per commission ⇒ never paid twice |
| affiliate_audit_events | `audit_logs` | **not a new table**: affiliate events go to the immutable `audit_logs` (rule 10) with `entity_type` = affiliate/commission/payout. A separate table would split the audit trail |
| settlements | `settlements(counterparty_type ∈ partner, affiliate, gateway)` | payouts post through `settlements` for the ledger view |

## 4. Entities (column level — final names fixed in the migration)
All tables: `id uuid pk`, `organization_id uuid not null` (composite FKs `(organization_id, id)`), `created_at`,
`updated_at`, `is_demo boolean not null default false`, RLS enabled **and forced**. Money = `bigint` minor + `currency char(3)`.

- **affiliates** — `profile_id` (nullable until invited), `category` ∈ {individual, influencer, football_organizer,
  coach, academy, hotel, school, corporate, agency}, `display_name`, `status` ∈ {active, suspended, terminated},
  `default_agreement_id`, `payout_method` (`bank_transfer`, `manual`; details stored as a Vault reference, never plain).
- **affiliate_applications** — applicant contact fields, `category`, `status` ∈ {submitted, under_review, approved,
  rejected}, `reviewed_by`, `reviewed_at`, `decision_reason`; approval creates the affiliate in the same transaction.
- **affiliate_agreements** — `affiliate_id`, `version`, `terms_hash`, `effective_from/to`, `signed_at`, `signed_by`,
  `commission_rule_ids uuid[]`; immutable after signing.
- **affiliate_links** — `affiliate_id`, `code` (unique per org, case-insensitive `citext`), `campaign`, `landing_path`,
  `active`, `expires_at`.
- **affiliate_clicks** — `link_id`, `occurred_at`, `ip_hash` (HMAC with rotating secret), `user_agent_hash`, `referrer_host`;
  monthly partitions; no raw IP.
- **referral_attributions** — `affiliate_id`, `link_id`, `customer_id`, `first_click_at`, `attributed_at`,
  `window_ends_at`, `model` ∈ {first_click, last_click} ⚖, unique (organization_id, customer_id) while active.
- **commission_rules** — identity: `name`, `scope` ∈ {global, affiliate, product}, `affiliate_id?`, `product_key?`, `active`.
- **commission_rule_versions** — `rule_id`, `version`, `kind` ∈ {fixed, percentage}, `amount_minor` (fixed) or
  `rate_bps` (percentage, 0–10 000), `currency`, `applies_to` ∈ {first_booking, every_booking}, `recurring_enabled`
  (default false), `cap_minor?`, `min_base_minor?`, `base_definition` (see §5), `effective_from/to`, immutable
  (UPDATE/DELETE blocked by trigger). Precedence: affiliate-specific > product > global.
- **commissions** — `affiliate_id`, `attribution_id`, `rule_version_id` (**retained forever**), `source_type`
  (booking, order, membership, game_registration), `source_id`, `base_minor`, `amount_minor`, `currency`, `status`,
  `eligible_at`, `approved_by/at`, `rejected_reason`, `idempotency_key`.
  **unique (organization_id, source_type, source_id, affiliate_id, rule_version_id)** + unique idempotency key ⇒ no duplicates.
- **commission_adjustments** — `commission_id`, `kind` ∈ {partial_refund, full_refund, manual, fraud}, `amount_minor`
  (signed), `reason`, `refund_id?`, `created_by`; append-only. Effective amount = amount + Σ adjustments, never below 0.
- **payout_requests** — `affiliate_id`, `requested_minor`, `currency`, `status` ∈ {requested, under_review, approved,
  processing, paid, failed, rejected}, `reviewed_by`.
- **payouts** — `payout_request_id?`, `affiliate_id`, `total_minor`, `status` (same lifecycle), `first_approver`,
  `second_approver` (must differ — check constraint), `external_reference`, `paid_at`, `settlement_id`.
- **payout_items** — `payout_id`, `commission_id`, `amount_minor`; **unique (commission_id) where payout not failed/rejected**.

## 5. Eligible revenue base ⚖ (proposed default)
`base = collected amount allocated to the source − refunds − VAT − discounts already deducted`; gateway fees **not**
deducted unless the owner chooses otherwise (`base_definition` records the choice per rule version so history is
reproducible). Computed only from `payments`/`refunds`/`invoice_items` (Phase 04) — never from `bookings.price_total_minor`.

## 6. Lifecycles
**Commission:** `pending` (attributed source created) → `eligible` (source **completed** — BR-70 — and paid; past the
refund-hold period ⚖) → `approved` (finance) → `payable` (included in an approved payout) → `paid`.
Side exits: `rejected` (fraud review, ineligible), `reversed` (full refund after approval; via adjustment, row kept).
A refund *after* `paid` creates a negative adjustment that nets against the next payout (clawback) ⚖.

**Payout:** `requested` → `under_review` → `approved` (two different approvers: owner + accountant, MFA, FINANCIAL §7)
→ `processing` → `paid` | `failed` (items released back to `approved`) ; `rejected` from review.

All transitions are SQL functions (pattern of migration 0800): permission check, row locks, audit row, outbox event.

## 7. Security & isolation
- New permissions: `affiliates.read`, `affiliates.manage`, `commissions.approve`, `payouts.request`,
  `payouts.approve` (two-person, MFA), `affiliates.export` (MFA). Grants per PERMISSION_MATRIX rows "affiliates.manage /
  commissions" and "payouts.approve".
- **Affiliate portal** (`/[locale]/partner/*`, separate layout): RLS policies restrict the `affiliate` role to rows
  where `affiliate_id = app_private.current_affiliate_id()`. Affiliates see their own links, clicks (aggregated),
  conversions (no customer names/phones — booking reference and date only), commissions, statements, payout requests.
  They never see other affiliates or customer PII.
- Fraud signals (review queue, not auto-reject): self-referral (affiliate profile = customer), many conversions from
  one ip_hash, refund ratio above threshold.

## 8. Migration plan (to execute in batch E, after Phase 04 tables exist)
| # | Migration | Content |
|---|---|---|
| 1 | `…_affiliates_core.sql` | affiliates, applications, agreements, links, clicks (partitioned), attributions; RLS forced; composite FKs; audit triggers |
| 2 | `…_commission_rules.sql` | rules + immutable versions; precedence function `app_private.resolve_commission_rule(...)` |
| 3 | `…_commissions.sql` | commissions, adjustments; unique keys; `app.accrue_commission(source)` called from booking completion / payment capture; refund hook creates adjustments |
| 4 | `…_payouts.sql` | payout_requests, payouts, payout_items; two-person approval check; ledger posting Dr 2300 Commissions payable / Cr Bank |
| 5 | `…_affiliate_permissions.sql` | permission seed + role grants; `catalogue.ts` + `PERMISSION_MATRIX.md` updated together (schema-drift and matrix tests enforce) |
| 6 | `…_affiliate_reports.sql` | read-only report functions (statements, performance) usable by Al Wasl Intelligence (rule 15) |

## 9. Acceptance tests (must be written and run — none exist yet)
1. Duplicate commission prevention: 100 concurrent `accrue_commission` calls for one source ⇒ exactly 1 row.
2. Rule versioning: editing a rule creates a new version; historical commissions keep their `rule_version_id` and amount.
3. Partial refund ⇒ proportional negative adjustment; full refund ⇒ `reversed`; refund after paid ⇒ clawback adjustment.
4. Never paid twice: a commission cannot appear in two non-failed payouts (unique + concurrency test).
5. Two-person rule: same user cannot be both approvers; non-MFA session refused.
6. Affiliate isolation: affiliate A cannot read affiliate B's rows or any customer PII (RLS, app check bypassed).
7. Cross-organization isolation for every new table (catalogue invariants).
8. Payout reconciliation: Σ payout_items = payout total; ledger balanced.
9. Demo separation: `is_demo` rows never included in real statements.
10. Money: all arithmetic in bigint; percentage rounding half-up per commission (lib/money `applyRateBps`).

## 9a. Client-stated rate (2026-11-29)
Al Wasl: **affiliates earn 5 %** → default global rule `kind = percentage`, `rate_bps = 500`, AED. Recorded only; no
migration or payout until batch E (needs Phase 04 collected payments, D-043). Confirmed: applies to **every booking**
(`applies_to = every_booking`, `recurring_enabled = true`), **paid monthly at month end**. Still to confirm: the base
(before/after VAT and discounts — see §5).

## 10. Open decisions ⚖
Attribution model and window (default proposal: last click, 30 days) · refund-hold period before `eligible` (proposal:
7 days after completion) · base definition (VAT/discounts/fees) · clawback vs write-off after paid · whether organizers
are paid through this engine or a separate organizer compensation (games, batch F) · payout minimum and schedule ·
VAT on affiliate invoices (registered affiliates) ⚖ B-07.
