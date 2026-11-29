# 04. Maintenance blocks | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Manage temporary closures and maintenance through the same physical availability engine.

## Dependencies and preflight

03 facilities and canonical booking allocations.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse or extend block records with resource/unit scope, reason, period, status, creator and audit. Distinguish maintenance from bookings and ordinary opening hours.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Calendar and list; create single/repeating block where supported; preview affected reservations; prevent silent cancellation; authorized resolution workflow; edit or release block with reason. Show operational closure and next available slot.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Block conflicts with active reservation; full-dome overlap; adjacent boundaries/changeover; overlapping blocks; cancellation releases correct interval; no revenue or booking count inflation.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
