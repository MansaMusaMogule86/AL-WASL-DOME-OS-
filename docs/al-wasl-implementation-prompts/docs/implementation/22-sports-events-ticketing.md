# 22. Sports, games, events and native ticketing | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Enable private facility bookings, individual game participation and spectator/event ticket commerce as separate flows using shared services. No ENTERTAINER.

## Dependencies and preflight

03 resource engine, 08 customers, 15 finance for paid sales; 21 attribution optional adapter. Respect actual phase gates and split this category into game registration, events, then tickets with tests per slice.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Evaluate games, teams, leagues, tournaments, events, sessions, ticket types, capacity, holds, orders, individual tickets and check-in events. Use central resource allocations, canonical payment records, expiring inventory and secure QR tokens.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Game creation/capacity/waitlist; tournament teams and schedules; event drafts, ticket categories, public localized storefront for authorized Dome events, secure checkout, digital tickets and staff QR verification. Demo only. No professional league ticket rights assumed. Connect referral attribution when available.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Concurrent capacity oversell; shared-resource conflict; duplicate verified payment webhook; expired hold; double scan; refunded ticket rejected; private ticket authorization; no publishing or live charging without authorization.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
