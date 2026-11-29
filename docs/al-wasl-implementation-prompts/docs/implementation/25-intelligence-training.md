# 25. Al Wasl Intelligence and guided training | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Complete missing read-only business assistant and role-aware tours without duplicating existing UI or creating a fake AI backend.

## Dependencies and preflight

Existing authorized reporting services and existing guided-tour implementation; unavailable modules must remain unavailable.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Inspect reporting tools, conversation scope, user tutorial preferences/progress and stable target registry. Limit AI context to authorized minimum data.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Header entry, collapsible panel, deterministic report tools, reporting period/metric definitions, safe failure. Guided tours after MFA, role-based steps, cross-page readiness, pause/resume and safe presentation mode; optional device narration. No automated mutations or fake answers.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Unauthorized tool call, tenant isolation, prompt injection in external content, unavailable report, missing tour target, no overlay blocking controls, no real mutations, keyboard focus and RTL.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
