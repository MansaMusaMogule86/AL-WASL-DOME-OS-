# 21. Affiliate program and commissions | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Implement first-class affiliate acquisition and commission accounting with separate affiliate portal.

## Dependencies and preflight

15 canonical finance, 02 reservations, 08 accounts; ticket attribution connects after 22. Respect actual affiliate phase gate.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Evaluate affiliates, agreements, codes, links, attribution, versioned rules, commissions, adjustments, payout requests/items and audit. Use unique order/eligible line/rule relationships and idempotency; define net eligible base and approval policy.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Application and approval, link/QR, tracked conversion, fixed/percentage rules, approved first/repeat booking eligibility, pending/approved/payable/paid/reversed lifecycle, partial refund adjustment, statements and payout review/reconciliation in demo. Separate attributed sales from commission expense. Portal only own records.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate attribution/webhook; rule version changes; partial/full refund; concurrent payout request; no double payment; no self-referral where policy prohibits; unauthorized affiliate data; no real payout or unapproved commission rate.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
