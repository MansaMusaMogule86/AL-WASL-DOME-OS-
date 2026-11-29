# 18. Academy performance | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build operational and financial intelligence per academy with documented definitions.

## Dependencies and preflight

11/12 schedules and 16/17 billing for financial metrics.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Use permission-aware aggregate views or reporting services; physical resource minutes and canonical financial records; preserve historical versions.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Booked hours, occupancy contribution, contracted value, invoiced/collected amounts, outstanding balances, revenue per booked hour and renewal dates. Date filters, drilldown, accessible charts, CSV where authorized.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Full dome no double-count; zero denominator; unknown values; date filters; refunds and collections; reconciliation and permissions; stable chart hover.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
