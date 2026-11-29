# 06. Bulk bookings | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Create multiple independent reservations from a reviewed batch, without duplicate allocations.

## Dependencies and preflight

02 reservations and 05 recurrence services where applicable.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse booking command and batch metadata/idempotency if needed. Do not create a parallel ledger or import real customer data.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Manual multi-slot selection and optional validated CSV template, dry-run with row errors and pricing, explicit commit summary, clear atomic versus approved partial semantics, bounded batch sizes and downloadable failure report.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate rows and retries; invalid dates or prices; conflicting resources inside/outside batch; mixed valid/invalid rows; no unauthorized imports; rollback and audit.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
