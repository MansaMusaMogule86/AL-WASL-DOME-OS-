# 19. Academy communications | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Provide academy-specific conversations, notes, tasks and correspondence drafts.

## Dependencies and preflight

09 contacts; existing communication adapters or 23; consent and permission rules.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Reuse shared inbox, contact links, message metadata, consent and audit. If adapters absent, keep notes/tasks/drafts functional and mark live sending unavailable.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Timeline, internal notes, follow-up tasks, renewal and invoice reminder drafts, approved template previews; Gmail/WhatsApp only through authorized adapters. Separate transactional from marketing; honor consent/opt-out and DND.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Unauthorized contact access; duplicate task/send protection; no live outbound in demo; missing credentials fail safely; untrusted incoming content cannot trigger mutations.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
