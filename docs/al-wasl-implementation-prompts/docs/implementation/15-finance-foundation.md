# 15. Finance foundation | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Implement the canonical financial domain before academy billing, paid ticketing or commission payouts.

## Dependencies and preflight

Existing Phase 04 or actual approved finance gate; 02 reservations and 08 customer accounts.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Inspect existing payment, invoice, ledger, allocation, credit/refund and settlement entities. Use immutable financial events, currency, tax/discount snapshots, provider references, idempotency and reconciliation; confirm tax/legal policy before live issuance.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Invoices/credit notes, cash and approved payment methods in demo, partial allocations, refund approval, balances, reconciliation, reporting and restricted exports. Separate booked value, invoices, collected payments, refunds, tax and recognized revenue. Use provider sandbox only if authorized; no raw card data.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate invoice/payment/webhook; partial payments and refunds; ledger reconciliation; failed/retried operations; concurrency; accountant permissions; no live payments; unknown balances not zero.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
