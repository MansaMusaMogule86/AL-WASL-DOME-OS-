# Database Schema

PostgreSQL (Supabase). Extensions: `pgcrypto` (gen_random_uuid), `btree_gist` (exclusion constraints),
`citext` (emails), `pg_cron` (sweeps), `supabase_vault` (secrets).

**Detail level:** Phase 01–02 tables are specified to column level and are the migration contract.
Phase 03+ tables are specified at entity/key/invariant level and **must be finalized in a decision record at
the start of their phase** (avoids freezing guesses before requirements are confirmed).

## 0. Global conventions (apply to every table unless stated)

| Convention | Rule |
|---|---|
| PK | `id uuid primary key default gen_random_uuid()` |
| Tenant column | `organization_id uuid not null references organizations(id)` |
| Tenant-safe FK target | `unique (organization_id, id)` on every tenant table |
| Tenant-safe FK | `foreign key (organization_id, x_id) references x(organization_id, id)` — cross-org links impossible |
| Timestamps | `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` (trigger) |
| Actors | `created_by uuid null references profiles(id)` where a human acts |
| Soft delete | `archived_at timestamptz null` for master data. **No soft delete for financial records** (they are reversed) |
| Demo data | `is_demo boolean not null default false` on master/transactional tables; production reports exclude `is_demo` |
| Money | `<name>_minor bigint not null check (>= 0 where applicable)`, `currency char(3) not null default 'AED'` |
| Enums | Postgres `text` + `check (status in (...))` (easier migrations than enum types) |
| RLS | `enable` + `force row level security`; default deny; policies by `is_member(org)` / `has_permission(org, perm)` |
| Indexes | Every FK column indexed; tenant-leading composite indexes `(organization_id, …)` |
| Audit | Trigger-based `audit_logs` row for tables flagged **Audit: full**; app-level audit for business events |

Helper SQL functions (security definer, `search_path` pinned): `current_user_id()`, `is_member(org)`,
`has_permission(org, perm_key)`, `is_platform_admin()`.

## 1. Review of the proposed logical entities (normalization decisions)

| Proposed | Decision | Reason |
|---|---|---|
| `booking_holds` | **Merged** into `bookings.status='held'` (D-013) | One allocation path; holds conflict by construction |
| `facility_blocks` | **Merged** into `bookings.kind='maintenance'` (D-014) | Same — blocks must conflict with bookings |
| — | **Added** `physical_units` | Required to model full dome sharing ground with pitches (D-002) |
| `facility_resource_mappings` | Kept: resource → physical unit | Core of D-002 |
| `availability_rules` + `operating_hours` | Kept separate: hours = weekly opening; rules = exceptions/closures/lead times | |
| `customer_contacts` | Kept (multiple phones/emails, WhatsApp opt-in per channel) | |
| `academy_invoice_links` | **Dropped** — invoices carry `source_type/source_id` + `academy_id` FK nullable | Avoid link table with no extra attributes |
| `settlements` + `partner_settlements` | **Merged** into `settlements(counterparty_type ∈ partner, affiliate, gateway)` | Same lifecycle |
| `payouts` + `payout_requests` | Kept: request (affiliate-initiated) ≠ payout (finance-executed) | Approval workflow |
| `integration_credentials` | Kept, stores **Vault references only** (D-018) | No secrets in plain tables |
| `game_teams` vs `teams` | Kept: `teams` are persistent; `game_teams` are per-game line-ups | |
| `leagues` vs `tournaments` | **Merged**: `competitions(format ∈ league, knockout, group_knockout)` + `competition_stages` | Same entities, different format |
| `league_standings` | **Derived view** (materialized), not a source table | Avoid drift from match results |
| `loyalty_accounts/transactions` | Kept, Phase 10 | |
| Customer wallet ("recharge/credit") | **Added** `customer_wallets`, `wallet_transactions` (ledger-backed, D-017) | Reported Playo recharge/credit reports |
| `roles` | Kept with `organization_id null` for system role templates | Track B custom roles |

## 2. Phase 01 — Organization & security (column-level)

### organizations
Purpose: tenant root. Not tenant-scoped itself.
| Column | Type | Constraints |
|---|---|---|
| id | uuid | PK |
| slug | citext | unique, check `slug ~ '^[a-z0-9-]{3,48}$'` |
| legal_name | text | not null |
| display_name_en / display_name_ar | text | not null |
| default_currency | char(3) | default 'AED', check `~ '^[A-Z]{3}$'` |
| timezone | text | default 'Asia/Dubai', check valid via `now() at time zone timezone` trigger |
| trn | text | null — UAE VAT TRN; check `~ '^[0-9]{15}$'` (verify format with accountant) |
| status | text | `active, suspended, closed` |
| created_at/updated_at | timestamptz | |
RLS: select if `is_member(id)`; insert/update platform_admin or owner (update limited columns). Delete: never (status=closed). Audit: full. Retention: life of contract + statutory period.

### venues
Purpose: physical sites of an organization (Al Wasl Dome = 1 venue). Columns: id, organization_id, name_en, name_ar,
address_en/ar, latitude numeric(9,6), longitude numeric(9,6), timezone (default org tz), status (`active, inactive`),
archived_at. Unique `(organization_id, name_en)`. RLS: member select; manage `venues.manage`. Audit: full.

### profiles
Purpose: one row per `auth.users` identity (staff, customer, partner users). Not tenant-scoped (a person can belong to several orgs).
Columns: id uuid PK = `auth.users.id` (FK, on delete restrict), full_name, preferred_locale (`en, ar`), phone_e164
(check E.164), avatar_path, created_at, updated_at. RLS: user reads/updates own; members of shared orgs read limited view
`profile_directory`. PII. Deletion: anonymize on erasure request (see SECURITY §9).

### roles
Columns: id, organization_id **nullable** (null = system template), key text (`owner, manager, accountant, receptionist,
operations, marketing, auditor, academy_rep, organizer, affiliate, partner_user, customer`), name_en, name_ar,
is_system boolean, unique `(organization_id, key)` (nulls not distinct). RLS: read for members; manage `roles.manage`; system roles immutable.

### permissions
Global catalogue: `key text PK` (e.g. `bookings.create`), module, description_en/ar, `is_sensitive boolean`
(sensitive ⇒ requires MFA-verified session, `aal2`). Seeded by migration; read-only at runtime.

### role_permissions
`(role_id, permission_key)` PK; FK to roles, permissions. Audit: full.

### organization_members
Columns: id, organization_id, user_id → profiles, role_id → roles (tenant-safe or system), status (`invited, active,
suspended, removed`), invited_by, invited_at, joined_at. Unique `(organization_id, user_id)`.
Check: role must be system or same org (trigger). Index `(user_id)`. RLS: members read own org's membership list if
`staff.read`; manage `staff.manage`; owners cannot remove last owner (trigger). Audit: full.

### staff_profiles
Columns: organization_id, member_id (unique, FK tenant-safe), employee_code, job_title_en/ar, venue_ids uuid[]
(or join table if needed), employment_status, hire_date. PII limited. Audit: full.

### organization_settings
Columns: organization_id PK/FK, booking_slot_minutes (default 30), hold_ttl_seconds (default 600),
cancellation_policy jsonb (validated by Zod + check `jsonb_typeof = 'object'`), vat_registered boolean, default_tax_rate_id,
invoice_prefix, receipt_prefix, locale_default, branding jsonb. Audit: full.

### audit_logs
Purpose: append-only security/business audit trail.
| Column | Type | Notes |
|---|---|---|
| id | bigint identity | PK (ordering) |
| organization_id | uuid | null only for platform events |
| occurred_at | timestamptz | default now() |
| actor_user_id | uuid | null for system |
| actor_type | text | `user, system, webhook, ai, platform_admin` |
| action | text | e.g. `booking.cancel`, `invoice.issue`, `member.role_change` |
| entity_type / entity_id | text / uuid | |
| before / after | jsonb | redacted of secrets; PII minimized |
| request_id | text | correlates with traces |
| ip / user_agent | inet / text | |
| reason | text | required for overrides & financial approvals |
Indexes: `(organization_id, occurred_at desc)`, `(entity_type, entity_id)`. RLS: select `audit.read` (owner, auditor);
**no update/delete grants to any app role**; trigger raises on UPDATE/DELETE. Retention: ≥ 5 years (A-09 — confirm statutory period).

## 3. Phase 02 — Facilities, availability, bookings (column-level)

### sports
`key text PK` (`football`, `padel`, …), name_en, name_ar. Global catalogue.

### facilities
Group of resources of one category at a venue. Columns: id, organization_id, venue_id (tenant FK), sport_key,
category (`indoor_6`, `indoor_full_9`, `outdoor_5`, `party_area`, free text allowed via check list extension), name_en/ar,
display_order, status, archived_at. Unique `(organization_id, venue_id, name_en)`.

### physical_units
Indivisible ground areas. Columns: id, organization_id, venue_id, code (unique per org), name_en/ar, status
(`active, out_of_service`). Never booked directly.

### facility_resources
Bookable product. Columns: id, organization_id, facility_id, code, name_en/ar, capacity_players int check > 0,
slot_minutes int check in (15,30,60) default 30, min_duration_minutes, max_duration_minutes
(check min ≤ max, multiples of slot), buffer_minutes default 0, is_online_bookable boolean, status. Unique `(organization_id, code)`.

### facility_resource_mappings
`(organization_id, resource_id, physical_unit_id)`; PK `(resource_id, physical_unit_id)`; tenant-safe FKs both sides.
Index `(physical_unit_id)`. Changes allowed only if no future active allocations reference the resource (trigger) — audit full.

### operating_hours
Columns: id, organization_id, venue_id or resource_id (one not null), weekday smallint 0–6 (ISO, Asia/Dubai),
opens_at time, closes_at time (allow overnight via `closes_next_day boolean`), valid_from date, valid_to date null.
Check: `opens_at <> closes_at`. Exclusion: no overlapping validity for same (scope, weekday).

### availability_rules
Exceptions: closures, special hours, booking windows. Columns: scope (`venue, facility, resource`), scope_id, kind
(`closed, special_hours, min_lead_minutes, max_advance_days, online_disabled`), period tstzrange null, value jsonb, reason.

### pricing_rules
Columns: id, organization_id, resource_id null (null = all in facility), facility_id null, name, priority int,
weekdays smallint[], start_time time, end_time time, valid_from/to date, channel (`any, online, reception, partner`),
customer_segment null, price_per_slot_minor bigint check ≥ 0, currency, tax_inclusive boolean, is_peak boolean, status.
Resolution: highest priority, then most specific scope; ties are a validation error at save time. Price **snapshotted**
into `booking_items` at booking time (never recomputed).

### bookings
| Column | Type | Constraints |
|---|---|---|
| id | uuid | PK |
| organization_id | uuid | tenant |
| reference | text | human code `AWD-260101-XXXX`, unique per org |
| kind | text | `customer, maintenance, academy, event, game, internal, external_channel` |
| resource_id | uuid | tenant FK |
| period | tstzrange | `[)`, non-empty, aligned to slot (function check) |
| status | text | `held, pending_payment, confirmed, checked_in, completed, cancelled, no_show, expired` |
| hold_expires_at | timestamptz | not null iff status in (`held`,`pending_payment`) |
| customer_id | uuid | tenant FK, required when kind=customer |
| channel | text | `reception, online, phone, partner, playo, api` |
| order_id | uuid | null until priced |
| recurring_booking_id | uuid | null |
| external_ref | text | for channel bookings; unique `(organization_id, channel, external_ref)` |
| idempotency_key | text | unique `(organization_id, idempotency_key)` |
| notes | text | |
| created_by | uuid | |
| cancelled_at / cancelled_by / cancellation_reason | | required together |
Indexes: `(organization_id, resource_id, lower(period))`, GiST `(period)`, `(customer_id)`, `(status) where status in ('held','pending_payment')`.
RLS: member select `bookings.read`; insert via `bookings.create` (online customers via `create_booking` RPC only);
customers select own (`customer.user_id = current_user_id()`). Delete: never. Audit: status changes → `booking_status_history` + audit_logs.

### booking_resource_allocations
Exactly as proven in spike: organization_id, booking_id, physical_unit_id, period, active boolean;
PK `(booking_id, physical_unit_id)`; **`EXCLUDE USING gist (physical_unit_id WITH =, period WITH &&) WHERE (active)`**.
Maintained only by DB functions (`create_booking`, `cancel_booking`, `expire_holds`) — no direct grants to app roles.
Buffers: allocation period = booking period extended by `buffer_minutes`.

### booking_items
Priced lines snapshot: booking_id, kind (`slot, addon, discount, fee`), description_en/ar, quantity, unit_price_minor,
tax_rate_bps int, tax_minor, total_minor, pricing_rule_id. Check `total_minor = quantity*unit_price_minor - discount + tax` via function.

### booking_participants
booking_id, customer_id null, name, phone, is_organizer, checked_in_at. Unique `(booking_id, customer_id)`.

### recurring_bookings
Series definition: resource_id, customer_id/academy_id, rrule text (RFC 5545 subset: weekly, interval, count/until),
start_time, duration_minutes, valid_from, valid_to, status. Occurrences materialized as `bookings` up to a horizon
(default 12 weeks) — **each occurrence is constraint-checked**; conflicts are reported, never silently skipped.

### booking_status_history
Append-only: booking_id, from_status, to_status, changed_at, changed_by, reason. Trigger-written.

### waitlists
resource_id, desired period tstzrange, customer_id, status (`waiting, offered, accepted, expired, cancelled`),
offered_hold_booking_id. Offer = creates a short hold for the waitlisted customer.

## 4. Phase 03+ domains (entity level — finalize at phase start)

### Customers & memberships (Phase 03)
- `customers` (org, profile_id null, display_name, preferred_locale, date_of_birth null, is_minor generated/maintained,
  status, source_channel, first_seen_at). Unique per org on normalized primary phone (partial, nullable).
- `customer_contacts` (type `phone, email, whatsapp`, value normalized, is_primary, verified_at).
- `customer_notes` (staff-only, visibility `staff, management`), `customer_tags` + `customer_tag_assignments`.
- `customer_consents` (purpose `marketing_email, marketing_whatsapp, sms, photos, data_processing`, granted boolean,
  source, captured_at, evidence jsonb) — append-only; current state is latest row per purpose.
- `customer_guardians` (guardian_customer_id, dependent_customer_id, relationship, verified_at) — minors cannot hold own login.
- `membership_plans` (kind `time_based, session_pack, credit_pack`), `memberships`, `membership_usage`.
- `customer_wallets`, `wallet_transactions` (D-017) — balance derived from ledger-backed transactions.

### Academies (Phase 03)
`academies`, `academy_contacts`, `academy_contracts` (rate, billing cycle, term, deposit), `academy_schedules`
(→ `recurring_bookings`), `academy_sessions` (attendance). Invoices link via `invoices.academy_id`.

### Finance & payments (Phase 04) — see FINANCIAL_ARCHITECTURE.md
`orders`, `order_items`, `invoices`, `invoice_items`, `credit_notes`, `credit_note_items`, `payments`,
`payment_attempts`, `payment_allocations`, `refunds`, `expenses`, `cash_registers`, `cash_register_sessions`,
`cash_movements`, `ledger_accounts`, `journal_entries`, `journal_lines`, `tax_rates`, `settlements`, `document_sequences`.

### Games, competitions, events (Phase 06)
`games`, `game_registrations`, `game_organizers`, `player_profiles`, `teams`, `team_members`, `game_teams`,
`game_checkins`, `competitions`, `competition_stages`, `competition_registrations`, `matches`, `match_events`,
`match_statistics`, view `competition_standings`; `events`, `event_packages`, `event_registrations`, `event_tickets`.
_Implemented early (D-050, migration 1500): `teams`, `team_members`, `games`, `game_registrations`, `competitions`
(league | knockout), `competition_teams`, `matches`, view `competition_standings`, `events`, `event_resources`,
`event_ticket_types`, `event_tickets`, `party_packages`, `parties`. Not yet: `game_organizers`, `player_profiles`,
`game_teams`, `game_checkins` (registrations carry check-in), `competition_stages`, `match_events`, `match_statistics`,
`event_packages`/`event_registrations` (ticket types cover them)._

### Inventory & POS (Phase 04)
`product_categories`, `products` (kind `goods, rental, service`), `inventory_locations`, `inventory_movements`
(append-only; stock = Σ movements), `rental_items`, `rental_allocations`, `suppliers`, `purchase_orders`, `purchase_order_items`.

### Affiliates & partners (Phase 08)
`affiliates`, `affiliate_links`, `affiliate_clicks` (hashed IP, partitioned monthly), `referral_attributions`,
`commission_rules`, `commissions` (state machine), `commission_adjustments`, `payout_requests`, `payouts`,
`partners`, `partner_offers`, `partner_redemptions`, `external_booking_mappings`.

### Communications & marketing (Phases 07, 10)
`email_accounts`, `conversations`, `messages`, `message_attachments` (Storage paths), `message_templates`
(per channel/locale; WhatsApp template approval status), `campaigns`, `campaign_recipients`, `coupons`,
`coupon_redemptions`, `automation_rules`, `automation_runs`, `notifications`, `notification_preferences`.
_Implemented early (D-049, migration 1400): `notifications` (derived from `audit_logs` by trigger; kind + params, read
state only) and `notification_preferences` (per user/org/category; channel `in_app` only until a provider is authorized)._

### Integrations & intelligence
`integration_connections`, `integration_credentials` (Vault refs), `integration_sync_runs`, `webhook_events`
(provider, provider_event_id **unique**, signature_valid, payload, processed_at), `outbox_events`,
`idempotency_keys` (scope, key, request_hash, response, expires_at), `ai_conversations`, `ai_messages`,
`ai_tool_executions`, `report_definitions`, `scheduled_reports`.

## 5. Retention & deletion summary (A-09: confirm with legal/accounting)

| Data | Retention | Deletion method |
|---|---|---|
| Financial documents, ledger | statutory (UAE VAT record-keeping — commonly cited as 5 years; **verify**) | never deleted; archived |
| Audit logs | ≥ 5 years | partition drop after retention |
| Bookings | 5 years (linked to finance) | customer anonymized on erasure |
| Customer PII | while active + defined inactivity period | erasure = anonymize PII, keep financial linkage |
| Messages/attachments | 2 years (proposal) | hard delete + Storage purge |
| Affiliate clicks | 13 months | partition drop |
| Webhook payloads | 90 days payload, metadata 2 years | payload nulled |
| AI conversations | 12 months (proposal) | hard delete |

## 6. Phase 01 implementation notes (as built)

Implemented in `supabase/migrations/2026112800{0100..0500}_*.sql`; mirrored in `src/db/schema/organizations.ts`.

| Topic | As built | Deviation from §2 |
|---|---|---|
| Schema | Tables in `app`, helpers in `app_private` | §0 implied `public` (D-019) |
| Roles | `app_server` (NOINHERIT, no grants) used by the app | new (D-020) |
| Tables | organizations, venues, profiles, permissions, roles, role_permissions, organization_members, organization_invitations, staff_profiles, organization_settings, audit_logs | `organization_invitations` added (D-021); members have no `invited` status (invitations replace it) |
| Helpers | `app_private.is_member`, `has_permission` (aal2 required for staff roles), `current_user_id`, `current_aal`, `claims` | MFA enforced in DB |
| RPCs | `app.my_memberships()`, `app.my_permissions(org)`, `app.staff_directory(org)`, `app.accept_invitation(token)`, `app.log_event(...)`, `app_private.bootstrap_organization(...)` (operator only) | |
| Guards | role-scope (cross-org role → 23503), owner grant/revoke needs `organization.ownership`, no self role/status change, last active owner (deferred), system roles immutable | |
| Audit | Row triggers on 8 tables, token hashes redacted, append-only (UPDATE/DELETE/TRUNCATE rejected for every role) | |
| Grants | No DELETE on any app table for any app role; column-level UPDATE grants | |
| Profiles | Created by trigger on `auth.users` insert | |

`is_demo` exists on organizations and venues in Phase 01; other tables gain it when created.

## 7. Phase 02 implementation notes (as built)

| Table | Notes |
|---|---|
| `sports` | global catalogue (`football`, `multi_sport`) |
| `facilities`, `physical_units`, `facility_resources`, `facility_resource_mappings` | composite tenant FKs; mapping changes blocked while upcoming allocations exist (AW031) |
| `operating_hours` | ISO weekday, `closes_next_day`; exclusion constraint prevents overlapping validity per venue/weekday |
| `availability_rules` | Phase 02 supports `closed` periods (venue- or resource-wide) |
| `pricing_rules` | price per slot in minor units; same-priority overlaps rejected by trigger (AW030); `00:00` end = midnight |
| `bookings` | contact name/phone (customer FK in Phase 03, D-040), price snapshot, idempotency key (unique per org), `moved_from_booking_id`, `recurring_booking_id`, cancellation fields required together |
| `booking_resource_allocations` | the exclusion constraint (D-002); no direct writes |
| `booking_items` | per-slot price lines; `total = quantity × unit` check |
| `booking_status_history` | trigger-written, append-only |
| `recurring_bookings` | ≤ 26 weeks (D-036) |

Configuration tables: members read; `facilities.manage` / `pricing.manage` write (no demo rows via the app). Booking tables:
`bookings.read` select only.

## 8. Phase 03 academy batch A (as built, D-045 — migration 0900)
`academies` (name_en unique per org on `lower(btrim())`, category, relationship_status, verification_status, pipeline_stage,
contact fields in E.164 / https-only, `advertised_*` consumer-facing schedule/age/program data, color, archived_at, is_demo),
`academy_contacts` (one primary per academy, email or phone required), `academy_verification_sources` (source_type, url,
checked_on, outcome, summary; append-only; checked ⇒ dated). Contracts, schedules, sessions, documents, invoice/affiliate
links and portal members are deliberately deferred (see D-045 for where each will live).
