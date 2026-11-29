# 10. Academy contracts | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build auditable B2B rental agreements with versioned rates and approval.

## Dependencies and preflight

09 directory, 03 facilities; financial posting gated by 15.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Evaluate contract, version, resource scope, pricing, billing period, documents, approval and status history. Store rates in minor units; preserve snapshots.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Draft, review, approve, activate, suspend, expire, terminate and renew according to policy. Hourly/fixed/seasonal/revenue share terms; deposits and holiday exceptions as configuration; secure document attachments; no automatic invoices until finance.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Invalid transitions/date ranges; approval permissions; amended contract does not rewrite prior booking/invoice; duplicate version; restricted document access; no assumed academy prices.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
