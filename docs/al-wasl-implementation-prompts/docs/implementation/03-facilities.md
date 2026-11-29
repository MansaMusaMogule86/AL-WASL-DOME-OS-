# 03. Facilities audit and completion | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Audit the already enabled facilities module and complete only missing configuration and validation.

## Dependencies and preflight

Existing Phase 02 resource engine; client geometry remains unconfirmed.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Inspect facilities, physical units, resource-to-unit relationships, operating hours, capacity, durations, changeover, pricing and status. Version material configuration; no destructive changes to historical bookings.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Show portrait pitch cards, expandable Dome map, resource editor, opening hours and pricing controls where permitted. Model shared resources, allow dynamic additions, surface impact preview before changing occupied units. Keep demo status global.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Shared-unit conflict both directions; configuration edits cannot invalidate existing reservations silently; invalid intervals/capacity; no duplicate utilization of shared ground; restricted editing; actual demo mapping clearly distinguished from verified production.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
