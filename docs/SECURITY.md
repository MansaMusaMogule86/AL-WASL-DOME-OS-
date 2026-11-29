# Security Architecture

Reference standard: OWASP ASVS 4.x Level 2 (target), OWASP Top 10 for LLM applications for the AI module.
⚖ = requires professional legal/compliance verification.

## 1. Defense layers
1. **Edge:** Vercel TLS; security headers (CSP with nonces, HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
   `Permissions-Policy`, `frame-ancestors 'none'`); rate limiting (Upstash) per IP + per actor + per route class.
2. **Authentication:** Supabase Auth. Staff: email + password with **mandatory TOTP MFA** (AAL2) before any dashboard
   access; sensitive permissions require a fresh AAL2 session (≤ 12 h). Customers: email/phone OTP or password; MFA optional.
3. **Application authorization:** `authorize(actor, permission)` in every Server Action / Route Handler; never in UI only.
   Navigation hides what the user cannot do, but hiding is cosmetic.
4. **Database authorization:** RLS **forced** on all tenant tables (`withRls`, D-004). App roles have no
   DELETE on financial/audit tables. Critical writes only through `SECURITY DEFINER` functions with pinned `search_path`
   and internal permission checks.
5. **Integrity:** exclusion constraints, composite tenant FKs, ledger balance triggers, immutability triggers.
6. **Audit:** append-only `audit_logs`; financial & privileged actions; reasons required for overrides.
7. **Observability:** Sentry (PII scrubbing on), OpenTelemetry traces with `request_id`, alerting on auth anomalies,
   webhook signature failures, RLS denials spikes, cash variance thresholds.

## 2. Secrets
- Never in git; `.env.example` holds names only. CI: gitleaks (or equivalent) on every push.
- `SUPABASE_SERVICE_ROLE_KEY` and DB URLs: server-only modules guarded with `import 'server-only'`; ESLint rule forbids
  importing them from client components; CI grep check on build output for key patterns.
- Integration tokens in Supabase Vault (D-018); rotation runbook per provider.

## 3. Input/output
- Zod validation at every boundary (forms, REST, webhooks, AI tool args).
- React output encoding by default; `dangerouslySetInnerHTML` banned by lint except sanitized email HTML rendering
  (DOMPurify in sandboxed iframe).
- CSRF: Server Actions have built-in origin checks; Route Handlers that mutate with cookies verify `Origin`; API-key
  routes are not cookie-authenticated.
- File uploads: Supabase Storage private buckets, signed URLs (short TTL), MIME/size allow-lists, malware scanning
  decision ⚖/cost (Phase 07).

## 4. Webhooks
Signature verification per provider (INTEGRATIONS.md), timestamp tolerance, raw-body handling, idempotent storage,
replay protection via unique provider event id.

## 5. Financial controls
Approval workflows (FINANCIAL_ARCHITECTURE §7), two-person rule for payouts, blind cash counts, immutable documents,
daily reconciliation, anomaly alerts (refund velocity, discount abuse, after-hours voids).

## 6. AI security (Phase 09)
- AI never holds DB credentials; it calls typed report tools executed server-side under the **requesting user's**
  permissions and RLS (`withRls`).
- Tool allow-list per role; arguments Zod-validated; result size caps; no SQL generation/execution.
- Prompt-injection: emails/WhatsApp/customer notes are untrusted content; they are passed as quoted data, never as
  instructions; AI outputs that would cause actions are **drafts requiring human approval**.
- All prompts/tool calls logged in `ai_tool_executions` (with PII minimization); rate and cost limits per user.

## 7. Customer data & minors
- Data minimization; consent records append-only; marketing only with recorded consent per channel.
- Minors: no self-registration below a configured age ⚖ (age threshold under UAE law/policy); dependent profiles
  managed by a verified guardian; minors' data excluded from marketing and AI exports; photos require guardian consent.
- Customer data export (owner role, audited, watermarked filename, expiring signed link).
- Data subject requests: export & erasure (anonymize, retain financial linkage) — runbook ⚖ under UAE PDPL
  (Federal Decree-Law No. 45 of 2021) and any DIFC/ADGM applicability (likely not applicable — confirm).

## 8. Payments & PCI
Hosted checkout / provider-hosted fields → no card data touches our servers (target SAQ A ⚖ confirm with acquirer).

## 9. Backup & recovery
- Supabase daily backups (plan-dependent); PITR add-on decision (OPERATING_COSTS). Quarterly restore drill into a
  non-production project with checksum comparisons of ledger totals.
- Logical export (pg_dump) of critical schemas nightly to separate storage (Phase 11) ⚖ residency.

## 10. Supply chain
Pinned versions + lockfile; `pnpm audit` and Dependabot/Renovate; GitHub CodeQL; no install scripts from untrusted
packages (`pnpm` `onlyBuiltDependencies` allow-list).

## 11. Incident response
Severity matrix, on-call contact (TBD), key rotation runbooks, customer notification ⚖ (PDPL breach-notification
obligations), post-mortem template (Phase 11).

## 12. Regulatory items requiring professional verification ⚖
| Topic | Question |
|---|---|
| UAE PDPL | Applicability, lawful bases, cross-border transfer to hosting/AI regions, breach notification |
| Data residency | Is hosting outside the UAE acceptable for this data class? (D-016) |
| VAT | Tax invoice content, rounding, revenue/VAT point for prepaid bookings & wallet top-ups, record retention |
| E-invoicing | Applicability and timeline of UAE e-invoicing mandate |
| Consumer protection | Cancellation/refund policy disclosure |
| Payments | Acquirer requirements, PCI SAQ level, stored-value (wallet) regulatory status — closed-loop credit should be confirmed as not requiring a stored-value licence |
| Minors | Age of consent for data processing; guardian verification standard |
| Marketing | WhatsApp/SMS/email marketing consent requirements (TDRA rules) |

## 13. Implemented in Phase 01 (verified)

| Control | Implementation | Evidence |
|---|---|---|
| Tenant isolation | RLS enabled + forced on all 11 `app` tables; composite FKs; role-scope guard | `tests/db/tenant-isolation.test.ts`, `catalog.test.ts` |
| Fail-closed DB access | `app_server` has no privileges; `withRls()` switches to `authenticated` per transaction | `tests/db/fail-closed.test.ts` |
| RBAC | 8 permissions × 12 system roles, evaluated in DB (`has_permission`) and app (`authorize`) | `permission-matrix.test.ts` (every role × permission) |
| Staff MFA | DB returns no permissions/rows for staff at aal1; app gate sends aal1 staff to `/mfa` | DB tests + `auth-gate.test.ts`; full journey in CI E2E |
| Privilege escalation | Managers cannot grant/revoke owner; no self-modification; last owner protected | `guards.test.ts` |
| Audit | Append-only, trigger-written, reasons for role/status changes, redaction | `audit-and-invitations.test.ts` |
| Invitations | 256-bit token, SHA-256 at rest, email-bound, ≤14 days, single use | same |
| CSP | nonce + strict-dynamic for scripts; `frame-ancestors 'none'`; HSTS; nosniff; Referrer-Policy; Permissions-Policy (all features off except `camera=(self)` for ticket QR scanning, D-051) | `auth-gate.test.ts` (CSP), `public.spec.ts` |
| Open redirect | `safeNextPath` allow-list | `auth-gate.test.ts` |
| Rate limiting | sign-in 5/min (IP+email hash), reset 3/5min, MFA 6/min, invites, mutations; Upstash with in-memory fallback | code review; Supabase Auth limits apply too |
| Secrets | `server-only`, ESLint bans service-role key & client DB imports, bundle scanner, gitleaks in CI | lint probe + planted-secret test |
| Account enumeration | identical sign-in error; password reset always "sent" | code review |
| Observability privacy | Sentry minimal `dataCollection`, no replay | `sentry-options.test.ts` |

**Supabase project settings required before any real use** (cannot be expressed in migrations): enable TOTP MFA, password
policy (≥12, mixed case + digit), email templates pointing at `/api/auth/confirm`, redirect URL allow-list, leaked-password
protection (plan-dependent ⚖), `app_server` LOGIN password stored in the hosting secret manager.

## 14. Runbook: rotating the `app_server` database password
Supabase's pooler (Supavisor) caches password verifiers (verified locally, D-033). Rotating naively locks the app out.
1. Announce a short maintenance window (staff app only).
2. `ALTER ROLE app_server PASSWORD '<new>'` using the admin connection (never commit the value).
3. Refresh the pooler's cached credentials (hosted Supabase: verify the current procedure in Supabase documentation /
   support before the first rotation ⚖; local: restart the pooler container).
4. Update `DATABASE_URL` in the hosting secret store and redeploy/restart the app.
5. Verify: sign in, open Staff; confirm `audit_logs` receives `auth.signed_in_mfa`.
6. If the new password is rejected: roll back to the previous password (still valid until step 2 is repeated).
