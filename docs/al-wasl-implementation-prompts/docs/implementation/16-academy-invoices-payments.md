# 16. Academy invoices and payments | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Connect academy contract billing to canonical finance without creating an academy-specific ledger.

## Dependencies and preflight

10 contracts and 15 canonical finance.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse invoice, invoice line, payment allocation and contract-version references. Unique billing period/contract idempotency where applicable.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Preview monthly/hourly/seasonal invoice, approved issuance in demo, payment allocation, credit note, statement and billing history. Show booked hours and pricing basis. Do not net affiliate commission automatically.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate period generation; changed rates preserve previous invoice; partial payment; refund/credit note; cross-tenant statement protection; totals reconcile.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
