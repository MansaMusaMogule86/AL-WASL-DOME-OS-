# AI Architecture — "Al Wasl Intelligence" (Phase 09)

> **Implemented as D-062 / D-063 (2026-12-01):** the model is reached through OpenRouter or any OpenAI-compatible router
> (`AI_BASE_URL`, `AI_API_KEY`, `AI_MODELS` = primary + client-side fallbacks, `provider.ts`); besides read tools the
> assistant has *proposal* write tools — nothing changes until a staff member confirms the card. Code:
> `src/modules/intelligence/server/{agent,provider,tools,records}.ts`, page `/app/intelligence`, migration 2570.

## 1. Principle
The LLM is a **language interface over deterministic, audited report functions**. It never computes financial
figures itself, never writes SQL, and never acts without human approval.

```
User (en/ar) ─▶ /app/intelligence ─▶ Orchestrator (server)
                                       │ system prompt + tool schemas permitted for actor's role
                                       ▼
                                 OpenAI-compatible router: OpenRouter / self-hosted (D-063)
                                       │ tool call {name, args}
                                       ▼
                     Tool executor: Zod-validate args → authorize(actor) → withRls(actor) → report function
                                       │ typed result + metadata {period, timezone, sources, definitions, generatedAt}
                                       ▼
                                 LLM phrases answer, must cite metadata
                                       ▼
                     Response renderer: numbers rendered from the tool result (not from LLM text) + chart/table
```
Every tool execution → `ai_tool_executions` (actor, tool, args, row counts, latency, cost).

## 2. Report tool catalogue (initial)

| Tool | Answers | Key definitions |
|---|---|---|
| `revenue_summary(period, basis)` | "How much money did we make this month?" | `basis ∈ collected, invoiced, recognized`; returns all three + refunds, VAT, outstanding — answer must state which |
| `bookings_count(period, groupBy)` | bookings today | excludes cancelled/expired unless asked |
| `resource_revenue_ranking(period)` | top pitch by revenue | recognized revenue per resource-hour |
| `occupancy_by_day(period)` | lowest occupancy days | booked unit-hours / open unit-hours |
| `academy_outstanding()` | which academy owes | aging buckets |
| `top_customers(period, metric)` | highest spending | collected net of refunds; excludes demo |
| `channel_revenue(period, channel)` | ENTERTAINER revenue | gross, commissions, net |
| `affiliate_performance(period)` | best affiliate | attributed revenue, commissions, reversals |
| `game_profitability(period)` | profitable games | revenue − referee/costs − resource opportunity value (definition to approve) |
| `cash_collected(day, register?)` | reception cash today | from cash sessions |
| `revenue_forecast(month)` | expected revenue | confirmed future bookings + recurring contracts (+ optional trend), clearly labelled **estimate** with method |
| `lapsed_customers(days)` | who hasn't booked | marketing consent shown |
| `opportunity_scan(period)` | revenue opportunities | rule-based signals (off-peak gaps, lapsed academies) → LLM summarises, labelled as suggestions |

All tools: read-only, organization-scoped, `is_demo` excluded by default, period resolved in Asia/Dubai and echoed back.

## 3. Answer contract
Every answer must include: reporting period (with timezone), data basis/definition, data sources (tables/report ids),
generation time, and caveats (e.g. "excludes bookings imported from Playo before migration"). If a question cannot be
answered by a tool, the assistant says so — no guessing.

## 4. Arabic
System prompt and tool descriptions in English; answers in the user's language; numbers/currency formatted by our renderer.
Arabic quality evaluated with a fixed bilingual question set (golden tests) before release.

## 5. Drafting features (Phase 07/09)
Email/WhatsApp reply drafts, conversation summaries, inquiry classification. Inputs are untrusted; outputs are drafts
requiring staff send. No auto-send in v1.

## 6. Evaluation & safety
- Golden dataset of questions → expected tool + args; CI runs against mocked LLM for routing tests and a scheduled
  live evaluation (non-blocking) with cost cap.
- Prompt-injection test suite (malicious emails/notes).
- Per-user rate limits, monthly cost budget with alerts, model/version pinned in config.
