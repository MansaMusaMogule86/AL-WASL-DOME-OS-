# Shared implementation contract

Read this file, the repository CLAUDE.md, current roadmap, decision register, design system, database migrations, existing tests and the selected module specification before editing. This library is a proposed execution queue, not a replacement for existing phase gates. Resolve the actual phase/dependency mapping from the repository; do not silently amend CLAUDE.md or treat a grey sidebar entry as proof that a backend is missing. Inventory routes, permissions, schema, services and tests first. Reuse working implementations and repair gaps only.

## Scope and safety

Al Wasl Dome only, not the entire sports club. Native ticket sales only; no ENTERTAINER integration. The existing demo layout is authorized for development following Phase 02 technical acceptance, while management confirmation of physical resources remains a production blocker. No production deployment, real transactions, payouts, external messaging, live provider connections or customer data migration without separate authorization. Do not overwrite unrelated working changes. Do not reveal credentials. Use isolated, labeled synthetic data. Respect existing phase gates; if a dependency is blocked, report it, do not fake a complete module or advance automatically.

## Engineering standard

Inspect actual Next.js, database, authentication, validation and query conventions before adding dependencies. Reuse canonical services. Enforce organization scope, existing authentication/MFA, server-side RBAC and database isolation, including background jobs and exports. Use tenant-safe relationships, constraints, indexes and transactional writes. For schema changes, add non-destructive versioned migrations with backfill and rollback/recovery instructions; test on a disposable database. Monetary amounts use integer minor units and explicit AED formatting. Instants are stored in UTC; business dates, recurrence and display use Asia/Dubai. Use idempotency keys for retriable mutations, signed webhooks where applicable, and audit events for consequential changes. Keep sensitive data out of logs and public assets.

## Design and UX

Reuse the approved black/yellow brand and Light/Dark/System appearance. Keep English and Arabic RTL. Use readable typography, short operational labels, single-line dates/status/money, accessible full text for long truncated values, keyboard focus and responsive tables. No floating assistant over controls. No hover-induced layout shifts. Full-width booking calendar with time rows and resource columns; portrait indoor pitches remain side by side. Preserve the existing OG login artwork and separate dashboard hero. Use real loading, empty, error and unavailable states; never invent data. Enable navigation only after functional acceptance; update permission-aware search, dashboard links and stable data-tour targets when relevant.

## Execution and acceptance

1. Inspect baseline; identify actual root causes, dependencies, existing implementation and test coverage. Record the planned files and any blocking requirements.
2. Implement only the selected module and minimal approved dependencies within its gate. Deliver real UI, server authorization, service operations, storage as needed, and domain validation. Avoid duplicate ledgers, customers, availability engines and permissions systems.
3. Exercise successful flows, invalid inputs, unauthorized roles, cross-organization access, retries, concurrent mutations and relevant edge cases. Run actual typecheck, lint, build and applicable unit/integration/browser tests using repository commands. Report commands, outcomes and failures honestly; never claim unexecuted tests passed.
4. Render and inspect at 1920x1080, 1440x900 and 390x844; check light/dark and RTL, with more breakpoints when relevant. Record screenshots and any limitations. Assert no overlapping short text, page overflow or accidental hover shifts.
5. Update existing roadmap/status/gap matrix and decision records without inventing a new source of truth. Add evidence and mark the module ready only if acceptance criteria pass. If blocked, keep its menu state truthful. Stop after this selected module and return the next recommended module, actual files, migrations, tests, screenshots and remaining blockers. Do not execute the next prompt automatically.
