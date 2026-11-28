# Entity Relationship Diagrams

Mermaid diagrams (render on GitHub). All tenant tables also reference `organizations` via `organization_id`;
those edges are omitted below except in §1 to keep diagrams readable.

## 1. Organization & security

```mermaid
erDiagram
  organizations ||--o{ venues : has
  organizations ||--|| organization_settings : configures
  organizations ||--o{ organization_members : has
  organizations ||--o{ roles : defines
  profiles ||--o{ organization_members : "belongs via"
  roles ||--o{ organization_members : grants
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
  organization_members ||--o| staff_profiles : extends
  organizations ||--o{ audit_logs : records
```

## 2. Facilities & bookings (core integrity model)

```mermaid
erDiagram
  venues ||--o{ facilities : contains
  sports ||--o{ facilities : categorizes
  venues ||--o{ physical_units : contains
  facilities ||--o{ facility_resources : offers
  facility_resources ||--o{ facility_resource_mappings : "consumes"
  physical_units ||--o{ facility_resource_mappings : "consumed by"
  facility_resources ||--o{ pricing_rules : priced_by
  facility_resources ||--o{ bookings : booked_as
  bookings ||--|{ booking_resource_allocations : "occupies (1 row per unit)"
  physical_units ||--o{ booking_resource_allocations : "EXCLUDE overlap"
  bookings ||--o{ booking_items : priced
  bookings ||--o{ booking_participants : includes
  bookings ||--o{ booking_status_history : transitions
  recurring_bookings ||--o{ bookings : generates
  customers ||--o{ bookings : makes
  bookings }o--o| orders : billed_by
  waitlists }o--|| facility_resources : for
```

Al Wasl configuration (seed, **pending confirmation B-02**):

```mermaid
flowchart LR
  P1[Resource: Pitch 1 · 6-a-side] --> U1((Unit IN-1))
  P2[Resource: Pitch 2 · 6-a-side] --> U2((Unit IN-2))
  P3[Resource: Pitch 3 · 6-a-side] --> U3((Unit IN-3))
  FD[Resource: Full Dome · 9-a-side] --> U1 & U2 & U3
  O5[Resource: Outdoor 5-a-side] --> UO((Unit OUT-1))
  PA[Resource: Fun Sports Party Area] --> UP((Unit PARTY-1))
```

## 3. Customers, memberships, academies

```mermaid
erDiagram
  customers ||--o{ customer_contacts : has
  customers ||--o{ customer_consents : grants
  customers ||--o{ customer_notes : annotated
  customers ||--o{ customer_guardians : "guardian of"
  customers ||--o{ memberships : holds
  membership_plans ||--o{ memberships : instantiates
  memberships ||--o{ membership_usage : consumed
  customers ||--o| customer_wallets : owns
  customer_wallets ||--o{ wallet_transactions : records
  academies ||--o{ academy_contracts : signs
  academy_contracts ||--o{ recurring_bookings : schedules
  academies ||--o{ invoices : billed
```

## 4. Finance

```mermaid
erDiagram
  orders ||--|{ order_items : contains
  orders ||--o{ invoices : invoiced_as
  invoices ||--|{ invoice_items : lines
  invoices ||--o{ credit_notes : corrected_by
  payments ||--o{ payment_allocations : allocated
  invoices ||--o{ payment_allocations : settled_by
  payments ||--o{ payment_attempts : attempts
  payments ||--o{ refunds : refunded_by
  cash_registers ||--o{ cash_register_sessions : opened
  cash_register_sessions ||--o{ payments : "collects (cash)"
  journal_entries ||--|{ journal_lines : "balanced lines"
  ledger_accounts ||--o{ journal_lines : posted_to
  tax_rates ||--o{ invoice_items : applied
```

## 5. Growth (affiliates, partners)

```mermaid
erDiagram
  affiliates ||--o{ affiliate_links : owns
  affiliate_links ||--o{ affiliate_clicks : tracks
  affiliate_clicks ||--o| referral_attributions : converts
  referral_attributions }o--|| orders : attributes
  commission_rules ||--o{ commissions : computes
  referral_attributions ||--o{ commissions : earns
  commissions ||--o{ commission_adjustments : adjusted
  affiliates ||--o{ payout_requests : requests
  payout_requests ||--o| payouts : fulfilled_by
  partners ||--o{ partner_offers : publishes
  partner_offers ||--o{ partner_redemptions : redeemed
  partner_redemptions }o--o| bookings : applied_to
  partners ||--o{ external_booking_mappings : maps
```
