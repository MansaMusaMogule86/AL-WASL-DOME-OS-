# 23. Marketing, communications and integrations | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build shared communication and promotion foundations; separate adapter setup from live access.

## Dependencies and preflight

08 contacts, approved provider adapters and current phase gates; finance/affiliate events as applicable.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Evaluate consent, templates, campaign, delivery events, coupon rules, integration account/token metadata and webhook logs. Encrypt credentials; do not invent external endpoints or claim provider approval.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Gmail/WhatsApp inbox and drafts where provider access exists, scoped OAuth, status/last sync, coupons, campaigns, opt-out, scheduled draft workflows and test recipients only. No real sends, spending or provider connections without approval.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Token scope and isolation; signature/idempotency; expired credentials; opt-out, DND, deduplication; coupon concurrency/limits; untrusted content; failed provider fallback.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
