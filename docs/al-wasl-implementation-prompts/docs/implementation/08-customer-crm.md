# 08. Customer CRM and memberships foundation | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Complete individual and B2B customer records and membership/package foundations needed by reception and academies.

## Dependencies and preflight

Existing Phase 03 authorization and canonical identity/customer model; finance gate for paid packages.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Inspect contacts, customer accounts, guardians, consent, memberships, package entitlements and booking links. Reuse identity; normalize phone/email for duplicate review, not automatic merge. Protect minors and minimize personal data.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Directory, profiles, search, duplicate review, controlled merge/archive, contact preferences, bookings and notes. Membership/package catalog, validity and entitlement rules if approved; paid activation depends on finance. Role-specific exports and guardian controls.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Duplicate and merge integrity; revoked consent; restricted child data; membership expiry and concurrent redemption where enabled; cross-tenant and role access; booking history preserved.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
