# 05. Recurring bookings | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build recurrence series with safe preview and occurrence management.

## Dependencies and preflight

01/02/03/04 and existing calendar engine.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse booking records; evaluate series, rule version, occurrences, exceptions and idempotency. Store local wall time and timezone plus UTC occurrence instants; bound recurrence horizon.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Weekly patterns, multiple days, start/end date, facility and duration, preview dates and conflicts, explicit all-or-nothing or approved partial policy. Edit one occurrence or future series; preserve past history and price snapshots.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate request; concurrency between preview and commit; holidays/exceptions; overlapping full dome; partial failure with accurate results; series edit/cancel scope; tenant isolation.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
