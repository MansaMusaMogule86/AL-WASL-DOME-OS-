# 11. Academy recurring reservations | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Allocate contracted academy pitch time through the central recurrence and booking engine.

## Dependencies and preflight

05 recurring bookings and 10 contracts.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse series, occurrences, account and contract-version references; do not introduce separate availability.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Preview weekly schedule against contract and resources; surface conflicts and alternatives; authorized confirmation; single/future edits, exceptions and contract end enforcement; show academy logo and source on calendar.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Conflict across academies, private bookings and full dome; invalid contract dates; concurrent commit; idempotency; canceled sessions; contract change history intact.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
