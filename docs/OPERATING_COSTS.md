# Estimated Infrastructure & Integration Costs

**No prices are stated as fact in this document.** Provider pricing changes frequently and was not verified against
official pricing pages in Phase 00. Phase 01 task: collect current quotes/pricing pages (with dates) and fill the
"Verified monthly cost" column. The only cost figure provided is the client-reported Playo console cost of
**~AED 300/month (reported, unverified)**.

## Cost drivers by service

| Service | Needed from | Pricing model (verify) | Expected tier for Track A | Cost drivers | Verified monthly cost |
|---|---|---|---|---|---|
| Vercel | Phase 01 (preview), 05 (prod) | per seat + usage | Pro (commercial use generally not allowed on Hobby — verify) | seats, bandwidth, function execution | TBD |
| Supabase | Phase 01 (local, free) → prod Phase 05 | per project plan + compute + usage | Pro; PITR optional add-on | DB compute size, storage, egress, PITR, branching | TBD |
| Upstash Redis | Phase 01 | pay-per-request / fixed plans | lowest paid or free tier | requests (rate-limit checks) | TBD |
| Sentry | Phase 01 | free dev tier / Team | Team when in production | events, replays (disabled), seats | TBD |
| Resend | Phase 07 | free tier / monthly by volume | low volume | emails/month, domains | TBD |
| WhatsApp Cloud API | Phase 07 | per message/conversation by category & country (UAE rates) | usage-based | utility vs marketing message volume | TBD |
| OpenAI | Phase 09 | per token by model | usage-based with monthly cap | questions/day, model choice, context size | TBD (budget cap proposed) |
| Payment gateway (Tap/Stripe) | Phase 04/05 | % + fixed per transaction; possibly monthly | merchant-negotiated | online transaction volume & card mix | **Client's quote needed** |
| Trigger.dev | Phase 07 | free tier / usage | free → paid as needed | runs, concurrency | TBD |
| Google Workspace (Gmail) | Phase 07 | per user (if not already owned) | existing? | mailboxes | Client to confirm |
| Apple Developer Program | Phase 10 (Wallet) | annual fee | — | — | TBD |
| Domain + DNS | Phase 05 | annual | — | — | Client to confirm |
| Accounting (Zoho Books/Xero) | Phase 10+ | per org plan | — | — | Client to confirm existing |
| Penetration test | Phase 11 | one-off engagement | — | scope | Quote |

## Cost comparison framing
A like-for-like comparison with Playo must include: platform hosting + vendors (above), payment fees (which exist in
both models), engineering/maintenance cost, and Playo's commission or fees on marketplace bookings (unknown — client
to provide Playo invoices). Savings claims will only be made after these numbers are collected.

## Cost controls
Budget alerts on every usage-based vendor; AI monthly cap; rate limiting; deferred vendors (D-009); quarterly review.
