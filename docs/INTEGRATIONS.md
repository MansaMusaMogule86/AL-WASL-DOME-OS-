# Integration Registry

**Rule:** no endpoint, scope, header or capability below is to be implemented from this document alone.
Each integration begins with a verification task against the official documentation linked, recorded in
`docs/DECISIONS.md`. Where details are listed, they reflect publicly known provider behaviour as of this writing and
are marked **(verify)** where they have not been re-checked in this phase. Costs are **not** stated here — see
`docs/OPERATING_COSTS.md`.

## Readiness levels
- **L0** Not feasible / no documented API → manual workflow or CSV only.
- **L1** Adapter contract + mock only.
- **L2** Sandbox verified.
- **L3** Production credentials connected (requires written authorization).

All integrations are **L0 or L1** at the end of Phase 00. No credentials exist in this repository.

## Common adapter contract
```ts
interface Adapter<Cfg> {
  readonly provider: string;
  healthCheck(ctx): Promise<Result>;
  // provider-specific operations, all returning Result<T, IntegrationError>
}
```
Credentials resolved at call time from Supabase Vault via `integration_credentials.vault_secret_id` (D-018).
Every outbound call: timeout, retry with exponential backoff + jitter on 429/5xx only, idempotency key where supported,
structured log + trace span, `integration_sync_runs` record for batch jobs.

## Registry

| Provider | Purpose | Official docs | Auth | Webhooks / signature | Sandbox | Phase | Readiness |
|---|---|---|---|---|---|---|---|
| **Gmail API** | Read/send authorized Al Wasl mailbox | developers.google.com/gmail/api | OAuth 2.0; scopes e.g. `gmail.readonly`, `gmail.send`, `gmail.modify` (verify minimal set) | Push via Cloud Pub/Sub watch (verify) | Test accounts | 07 | L1 |
| **Google Calendar** | Optional staff/academy calendar sync | developers.google.com/calendar | OAuth 2.0 | Push notification channels (verify) | yes | 10 | L1 |
| **Resend** | Transactional email | resend.com/docs | API key | Webhooks signed via Svix headers (verify) | test mode / domain verification | 07 | L1 |
| **WhatsApp Cloud API (Meta)** | Confirmations, reminders, conversations | developers.facebook.com/docs/whatsapp/cloud-api | System-user access token (Business Manager) | `X-Hub-Signature-256` HMAC-SHA256 with app secret (verify) | test number | 07 | L1 |
| **Tap Payments** | Card/Apple Pay payments in AED | developers.tap.company | Secret key (server) | Webhook with hash/signature — **verify exact scheme** | sandbox keys | 04/05 | L1 (D-010) |
| **Stripe** | Alternative gateway | docs.stripe.com | Secret key; restricted keys preferred | `Stripe-Signature` (HMAC, timestamp tolerance) | test mode | 04/05 | L1 (D-010) |
| **OpenAI** | Al Wasl Intelligence, drafts, classification | platform.openai.com/docs | API key (server only) | n/a | n/a | 09 | L1 |
| **ENTERTAINER** | Voucher/offer redemptions | No public partner API verified | — | — | — | 08 | **L0** → manual redemption log + settlement CSV |
| **Playo** | Existing channel bookings; migration | No public partner API verified | — | — | — | 08/11 | **L0** → manual/CSV import of channel bookings; authorized data export for migration |
| **Esaad / Fazaa / Emirates Platinum** | Discount programmes | No public API verified | — | — | — | 08 | **L0** → staff verifies card, records redemption + evidence |
| **Hotels, schools, corporates, academies** | B2B partners | n/a | Partner portal + API keys (our API) | Our outbound webhooks (signed HMAC) | — | 08 | design |
| **Google Maps** | Venue map/directions on public site | developers.google.com/maps | API key restricted by HTTP referrer | n/a | n/a | 05 | L1 (embed may need no key — verify) |
| **Google Analytics 4** | Web analytics | developers.google.com/analytics | Measurement ID; Measurement Protocol secret server-side | n/a | debug view | 05 | L1 — consent-gated |
| **Meta Conversions API** | Ad attribution | developers.facebook.com/docs/marketing-api/conversions-api | Access token | n/a | Test events | 10 | L1 — consent-gated, hashed PII |
| **Zoho Books / Xero** | Accounting sync | zoho.com/books/api/v3 · developer.xero.com | OAuth 2.0 | provider webhooks (verify) | trial orgs | 10+ | L1 — choose one |
| **Apple Wallet** | Membership/game passes | developer.apple.com/documentation/walletpasses | Pass Type ID certificate (Apple Developer Program) | pass web service (APNs updates) | yes | 10 | L1 |
| **Google Wallet** | Passes | developers.google.com/wallet | Service account | callbacks (verify) | demo mode | 10 | L1 |

## Provider-specific notes and risks

- **Gmail restricted scopes.** Reading mail uses Google *restricted* scopes. For an app used by external users this
  triggers OAuth verification and a third-party security assessment; if Al Wasl uses Google Workspace and the OAuth
  app is configured as *Internal* to that Workspace, verification is generally not required (verify). → Decision needed:
  Workspace vs consumer Gmail (Q-12).
- **WhatsApp.** Business-initiated messages outside the customer-service window require pre-approved templates;
  pricing is per conversation/message category and changes over time (verify current model). Opt-in required.
- **Payments.** Prefer hosted checkout/redirect or provider-hosted fields to keep PCI scope minimal (SAQ A target).
  Never store PAN. Always confirm payment state by server-side retrieval, not by client redirect parameters.
- **OpenAI.** Send minimum necessary data; no raw PII where aggregates suffice; review data-processing/retention terms. ⚖ cross-border transfer.
- **Playo / ENTERTAINER.** We will not scrape or automate their consoles. Any API access requires a written agreement
  and official documentation provided by the partner.

## Credential & environment variables (names only — values never committed)
```
NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY        (public by design; RLS protects data)
SUPABASE_SERVICE_ROLE_KEY                                      (server only; jobs/webhooks)
DATABASE_URL, DATABASE_URL_DIRECT                              (server only)
UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN
SENTRY_DSN, SENTRY_AUTH_TOKEN (CI only)
RESEND_API_KEY, RESEND_WEBHOOK_SECRET                          (Phase 07)
WHATSAPP_ACCESS_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN (Phase 07; may move to Vault)
GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET             (Phase 07)
PAYMENT_PROVIDER, TAP_SECRET_KEY | STRIPE_SECRET_KEY, *_WEBHOOK_SECRET (Phase 04/05)
OPENAI_API_KEY                                                 (Phase 09)
```
`.env.example` (Phase 01) lists names with empty values; CI secret scanning blocks committed secrets.
