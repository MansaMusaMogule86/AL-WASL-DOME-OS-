# 02. Reservations | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Deliver the canonical reservation management list and detail workflow for all permitted booking sources.

## Dependencies and preflight

01 booking calendar and existing booking engine.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse booking records, allocation, pricing snapshot, customer/account links, status history and audit. Define supported lifecycle transitions from actual services; keep payment status separate.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Search by reference, customer, facility, date and source; filter status; show booking timeline, amounts and resource allocation. Create, reschedule, cancel and confirm only through canonical transactional operations. Require reasons and approvals where policy demands. Preserve original quote and audit history. Export only permitted fields.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Invalid lifecycle transition; overlapping reschedule rollback; cancellation releases only intended allocation; retries do not create duplicates; no unauthorized changes; payment/refund unavailable until finance gate.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
