# Al Wasl Dome OS implementation library

Copy `docs/implementation/` into the existing repository. Do not replace CLAUDE.md. The numbered queue is a proposed dependency order based on the supplied UI screenshots and earlier approved scope, not verified repository state. Existing phase gates take priority. If a later numbered file is a prerequisite (e.g. customer CRM for reception, communications adapter for academy inbox), stop and select that authorized prerequisite first, then resume the blocked module. The archive includes later category prompts as planning documents, not blanket authorization.

## How to run

Paste the following into Claude Code for the first run:

> Read CLAUDE.md, docs/implementation/00-shared-contract.md and docs/implementation/01-booking-calendar.md. Inspect actual repository and current phase gates. Execute only the Booking Calendar module if authorized. Preserve all existing work and demo safeguards. Run acceptance checks, inspect actual rendered screenshots, update the existing project status records, and stop. If a prerequisite is missing, report it without pretending completion.

For later runs replace the selected module filename with the next authorized file. Do not ask Claude to execute the whole directory in one run. Module files share the contract rather than duplicating common rules. Keep project state in existing canonical roadmap and decision register.

## Queue

| File | Module | Main dependency |
|---|---|---|
| [01-booking-calendar.md](01-booking-calendar.md) | Booking calendar | Phase 02 technical acceptance and the authorized Phase 03 demo exception. Inspect the existing dashboard preview and canonical availability service. |
| [02-reservations.md](02-reservations.md) | Reservations | 01 booking calendar and existing booking engine. |
| [03-facilities.md](03-facilities.md) | Facilities audit and completion | Existing Phase 02 resource engine; client geometry remains unconfirmed. |
| [04-maintenance-blocks.md](04-maintenance-blocks.md) | Maintenance blocks | 03 facilities and canonical booking allocations. |
| [05-recurring-bookings.md](05-recurring-bookings.md) | Recurring bookings | 01/02/03/04 and existing calendar engine. |
| [06-bulk-bookings.md](06-bulk-bookings.md) | Bulk bookings | 02 reservations and 05 recurrence services where applicable. |
| [07-reception-check-in.md](07-reception-check-in.md) | Reception and check-in | 02 reservations; 08 customer CRM where customer search is required; ticket scanning belongs to 22. |
| [08-customer-crm.md](08-customer-crm.md) | Customer CRM and memberships foundation | Existing Phase 03 authorization and canonical identity/customer model; finance gate for paid packages. |
| [09-academy-directory.md](09-academy-directory.md) | Academy overview, directory and contacts | Existing Academy Batch A; 08 for shared B2B identities if required. |
| [10-academy-contracts.md](10-academy-contracts.md) | Academy contracts | 09 directory, 03 facilities; financial posting gated by 15. |
| [11-academy-recurring-reservations.md](11-academy-recurring-reservations.md) | Academy recurring reservations | 05 recurring bookings and 10 contracts. |
| [12-training-schedules.md](12-training-schedules.md) | Academy training schedules | 09 directory, 11 academy reservations. |
| [13-coaches-representatives.md](13-coaches-representatives.md) | Coaches and representatives | 09 academy directory and existing staff identity controls. |
| [14-camps-seasonal-programs.md](14-camps-seasonal-programs.md) | Camps and seasonal programs | 09 directory, 03/05 booking allocation; 22 native registration and 15 finance for paid sales. |
| [15-finance-foundation.md](15-finance-foundation.md) | Finance foundation | Existing Phase 04 or actual approved finance gate; 02 reservations and 08 customer accounts. |
| [16-academy-invoices-payments.md](16-academy-invoices-payments.md) | Academy invoices and payments | 10 contracts and 15 canonical finance. |
| [17-academy-outstanding-balances.md](17-academy-outstanding-balances.md) | Academy outstanding balances | 16 academy billing and 15 ledger. |
| [18-academy-performance.md](18-academy-performance.md) | Academy performance | 11/12 schedules and 16/17 billing for financial metrics. |
| [19-academy-communications.md](19-academy-communications.md) | Academy communications | 09 contacts; existing communication adapters or 23; consent and permission rules. |
| [20-academy-settings.md](20-academy-settings.md) | Academy settings | 09/10 and existing organization settings. |
| [21-affiliates-commissions.md](21-affiliates-commissions.md) | Affiliate program and commissions | 15 canonical finance, 02 reservations, 08 accounts; ticket attribution connects after 22. Respect actual affiliate phase gate. |
| [22-sports-events-ticketing.md](22-sports-events-ticketing.md) | Sports, games, events and native ticketing | 03 resource engine, 08 customers, 15 finance for paid sales; 21 attribution optional adapter. Respect actual phase gates and split this category into game registration, events, then tickets with tests per slice. |
| [23-marketing-communications.md](23-marketing-communications.md) | Marketing, communications and integrations | 08 contacts, approved provider adapters and current phase gates; finance/affiliate events as applicable. |
| [24-administration.md](24-administration.md) | Administration, staff, security and settings | Existing Phase 01 foundation and roadmap. Audit enabled components rather than rebuilding. |
| [25-intelligence-training.md](25-intelligence-training.md) | Al Wasl Intelligence and guided training | Existing authorized reporting services and existing guided-tour implementation; unavailable modules must remain unavailable. |

## Important limits

The screenshots show grey and enabled entries, not proof of the actual backend implementation or phase readiness. Physical facility configuration is still a production blocker. Actual contract terms, commercial rates, provider access, tax policy, and native ticket sale permissions require management confirmation. The prompts are structurally reviewed, not executed against Claude or the repository.
