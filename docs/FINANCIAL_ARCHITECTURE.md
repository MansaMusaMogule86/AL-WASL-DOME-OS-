# Financial Architecture

**Status:** design. Items marked ⚖ require verification by a UAE-qualified accountant / tax advisor before Phase 04 sign-off.
No real Al Wasl financial figures exist in this repository; all examples are illustrative.

## 1. Principles
1. Integer minor units (`bigint`, fils) + `currency char(3)`. AED has 2 decimal places (1 AED = 100 fils).
2. Double-entry: every financial event posts a balanced journal entry.
3. Immutability: issued invoices, receipts, credit notes, posted journal entries cannot be updated or deleted.
4. Reversal not mutation: corrections via credit notes, refund entries, reversing journals.
5. Separation of concepts — never conflate:

| Concept | Definition | Source |
|---|---|---|
| **Collected** | Money received (cash, card, gateway capture), net of nothing | `payments` status captured |
| **Invoiced** | Amount on issued tax invoices | `invoices` issued |
| **Outstanding** | Invoiced − allocated payments − credit notes | derived |
| **Refunded** | Money returned | `refunds` succeeded |
| **Tax (VAT)** | Output VAT on invoices | `invoice_items.tax_minor` |
| **Recognized revenue** | Revenue earned when service delivered (booking date passed) | ledger, revenue account |
| **Deferred revenue** | Paid but not yet delivered (future bookings, wallet credit, membership) | liability account |

## 2. Documents & flow

```
booking/POS/membership ──▶ order (draft → confirmed)
                              │
                              ├─▶ invoice (issued, numbered, immutable) ─▶ PDF (en/ar)
                              │
payment (cash/card/gateway/wallet/partner voucher) ─▶ payment_allocations ─▶ invoice
refund ─▶ credit_note (if invoice issued) + refund payment out
```

- `document_sequences(organization_id, doc_type, fiscal_year, next_value)` — gap-free numbering via row lock
  (`UPDATE … RETURNING`) in the issuing transaction. ⚖ Confirm numbering format and whether gaps are permitted.
- Invoice PDF must show supplier TRN, invoice number, date, VAT amounts in AED. ⚖ Confirm full tax-invoice and simplified-invoice field requirements under UAE VAT law.
- ⚖ **UAE e-invoicing:** a national e-invoicing programme is being introduced in phases; confirm applicability and timeline for Al Wasl and whether an accredited service provider integration is required. This could add a Phase 04/11 integration.

## 3. Chart of accounts (minimal, configurable per org)

| Code | Account | Type |
|---|---|---|
| 1000 | Cash on hand (per register) | Asset |
| 1010 | Bank | Asset |
| 1020 | Gateway clearing (per provider) | Asset |
| 1100 | Accounts receivable | Asset |
| 1150 | Partner receivables (ENTERTAINER, etc.) | Asset |
| 2100 | VAT output payable | Liability |
| 2200 | Deferred revenue — bookings | Liability |
| 2210 | Customer wallet balances | Liability |
| 2220 | Membership deferred revenue | Liability |
| 2300 | Commissions payable (affiliates) | Liability |
| 2400 | Refunds payable | Liability |
| 4000 | Revenue — pitch rental (sub-accounts per facility) | Income |
| 4100 | Revenue — academies | Income |
| 4200 | Revenue — events/parties | Income |
| 4300 | Revenue — POS goods | Income |
| 4900 | Discounts / promotions (contra) | Income |
| 5000 | Gateway fees | Expense |
| 5100 | Affiliate commissions | Expense |
| 5200 | Partner channel commissions | Expense |
| 5900 | Cash over/short | Expense |

⚖ Revenue recognition timing (at booking date vs. payment), wallet top-ups as liabilities (D-017), and treatment of
partner vouchers must be confirmed.

### Example postings (illustrative amounts)
- Online prepayment AED 315.00 incl. 5% VAT for a future booking:
  Dr Gateway clearing 31,500 / Cr Deferred revenue 30,000 / Cr VAT output 1,500. ⚖ VAT point.
- Booking date passes: Dr Deferred revenue 30,000 / Cr Revenue — pitch 30,000.
- Gateway settlement with fee: Dr Bank, Dr Gateway fees / Cr Gateway clearing.

## 4. Integrity enforcement
- `journal_lines`: `debit_minor >= 0, credit_minor >= 0, (debit_minor = 0) <> (credit_minor = 0)`.
- Deferred constraint trigger: Σdebit = Σcredit per `journal_entry_id` at commit.
- Trigger blocks UPDATE/DELETE on posted entries and issued documents.
- `payment_allocations`: Σ allocations per payment ≤ payment amount; per invoice ≤ invoice total (trigger with row locks).
- Refund ≤ captured − already refunded (row lock on payment).
- VAT: computed per line by `lib/money/vat.ts` with a single documented rounding rule (half-up to fils per line proposed). ⚖
- Every mutation: audit_logs + outbox event.

## 5. Cash management
- `cash_registers` (per venue/desk) → `cash_register_sessions` (open float, opened_by, closed_by, counted amount,
  expected amount, variance). Expected = float + cash payments − cash refunds ± movements.
- Close requires blind count (expected hidden until submitted); variance above threshold needs manager approval.
- Daily reconciliation report: per session, per method, per channel, Asia/Dubai business day.

## 6. Gateway reconciliation
Import provider settlement reports (API where documented, else CSV) → `settlements` → match to `payments` by
provider charge id; unmatched items queue for finance review.

## 7. Approval workflows
| Action | Approval |
|---|---|
| Refund > threshold (configurable) | manager or accountant |
| Manual discount > N% | manager |
| Credit note | accountant |
| Write-off of outstanding | owner |
| Payout to affiliate | accountant + owner (two-person) |
| Cash variance > threshold | manager |

## 8. Exports
Excel (XLSX) and PDF exports for invoices, payments, VAT summary, ledger, aging. Exports are permission-gated
(`finance.export`) and audited. Accounting sync (Zoho Books or Xero) in Phase 10+ via documented APIs only.
