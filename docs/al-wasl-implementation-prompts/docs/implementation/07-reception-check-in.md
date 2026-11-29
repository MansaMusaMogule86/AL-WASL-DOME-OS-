# 07. Reception and check-in | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build a reception desk for arrivals, booking lookup and attendance. If customer services are not ready, complete safe booking lookup and defer dependent workflow.

## Dependencies and preflight

02 reservations; 08 customer CRM where customer search is required; ticket scanning belongs to 22.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse reservation and customer references; evaluate attendance/check-in events with actor, time, source and reversal reason. Keep attendance distinct from payment and booking confirmation.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Today arrivals, upcoming and late/no-show lists, authorized search, check-in confirmation, reversal with reason, optional booking QR if approved, clearly displayed payment status when available. No duplicate check-in or implicit payment.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Concurrent duplicate scan/check-in; cancelled or wrong-day booking; unauthorized reversal; offline failure; tenant isolation; no changes to payments.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
