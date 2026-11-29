# 13. Coaches and representatives | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Manage academy business representatives and coaches without implicitly granting staff or portal privileges.

## Dependencies and preflight

09 academy directory and existing staff identity controls.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse contacts and academy relationships; evaluate role, validity, invitation/portal link, emergency data only if necessary. Separate external contacts from authenticated staff.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Directory, assignments to academy/program/session, active/inactive status, contact edit and authorized portal invitations only if implemented. Secure document metadata when necessary.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

External contact cannot access CRM by default; scoped portal access; duplicate contacts; revocation; restricted exports; no exposure of child participant data.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
