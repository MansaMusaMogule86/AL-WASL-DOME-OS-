# 14. Camps and seasonal programs | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Manage camp organizers, schedules and capacities; defer paid registration until approved commerce services.

## Dependencies and preflight

09 directory, 03/05 booking allocation; 22 native registration and 15 finance for paid sales.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Evaluate camp/program/session, organizer, resource reservation, participant capacity, age eligibility, guardian consent and registration links. Historical Ajax camp stays historical.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Create draft camp, schedule resources, define daily/weekly passes, staffing and add-ons, attendance and capacity reporting. Safe demo registration only through approved canonical registration service; no public publishing or actual charging.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Resource conflicts; concurrent capacity when registration enabled; guardian access; historical camp not active; canceled session and date rules; no duplicate financial records.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
