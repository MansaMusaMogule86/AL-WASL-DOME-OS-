# 01. Booking calendar | Claude Code implementation prompt

Read `docs/implementation/00-shared-contract.md` and `CLAUDE.md` first. The shared contract is mandatory. Execute this module only; the numbered files are a proposed queue, not permission to bypass phase gates.

## Objective

Build a dedicated, full-width reception scheduling workspace, separate from the overview preview. Reuse the existing engine; do not invent a second calendar backend.

## Dependencies and preflight

Phase 02 technical acceptance and the authorized Phase 03 demo exception. Inspect the existing dashboard preview and canonical availability service.

Inspect actual routes, schema, services, permissions, phase status and existing tests. If the prerequisites are missing, report the precise blocker and the smallest permitted prerequisite; do not mark this module active or silently change the roadmap.

## Data and service design

Inspect resource mappings, physical units, slot intervals, opening rules, holds, reservations, closures and pricing quotes. Reuse server queries for range availability and booking details.

Use existing architecture, validate all inputs on the server, enforce organization and role scope, and document actual schema/service changes. Define error handling and transaction boundaries before implementation.

## Workflows and interface

Time rows; facility columns for configured pitches, full dome, outdoor and party area. Day/week, date navigation, today, filters, current-time marker, sticky headers, full calendar link, compact legend, accessible cells, details drawer and booking creation for permitted staff. Show unavailable past, closed, held and overlapping resources correctly. Fit all six configured facilities at suitable desktop widths; scroll within calendar only if needed. Preserve date/filter on navigation. Handle 30/60-minute resources without suggesting invalid starts.

Implement end-to-end working authorized workflows, including loading, empty, error and disabled states. Preserve established design system, accessibility, localization and stable tutorial targets. Integrate navigation and dashboard only when functional.

## Module acceptance tests

Simultaneous requests for the same resource; full-dome overlap in both directions; expired holds; closed or past time; minimum duration; 30/60-minute boundaries; role restrictions; no dashboard regression. At 1440 and 1920 verify usable column widths and no clipping; confirm hover/filter changes do not shift surrounding layout.

Add or update actual automated tests covering these cases. Inspect rendered screenshots; run shared contract verification. Do not fabricate results.

## Completion and handoff

Report what existed, what was built, files, migrations, test commands/results, visual evidence, security checks, unmet criteria and phase readiness. Enable sidebar entry only if the module passes its acceptance gate. Update the canonical project status documentation and stop. Do not deploy or proceed to another module automatically.
