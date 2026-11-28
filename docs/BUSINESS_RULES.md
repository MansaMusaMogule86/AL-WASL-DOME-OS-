# Business Rules

Status: **R** reported in brief · **P** proposed default (configurable, needs client confirmation) · **Q** open question.
No rule marked P or Q is final.

## Facilities & booking
| # | Rule | Status |
|---|---|---|
| BR-01 | Indoor pitches booked in 30-minute intervals | R |
| BR-02 | Three indoor 6-a-side pitches; one Full Dome 9-a-side | R |
| BR-03 | Full Dome occupies all three indoor pitches | Q (B-02) |
| BR-04 | Minimum booking duration 60 min; max 180 min | P |
| BR-05 | Online holds expire after 10 minutes | P |
| BR-06 | Online bookings require full prepayment; reception may confirm pay-at-venue | P |
| BR-07 | Cancellation: free ≥ 24 h before; 50% fee 6–24 h; no refund < 6 h; refunds to original method or wallet | P / Q |
| BR-08 | No-show marked by staff after start + 15 min | P |
| BR-09 | Recurring series: up to 12 weeks materialized ahead; conflicts block creation unless explicitly skipped | P |
| BR-10 | Maintenance blocks override nothing — conflicting bookings must be moved/cancelled with reason | P |
| BR-11 | Bookings for times in the past are rejected except by manager with reason (back-office correction) | P |

## Pricing
| BR-20 | Peak/off-peak pricing by weekday & time window per resource | R (pricing configuration exists) |
| BR-21 | Prices snapshotted at booking; later price changes don't affect existing bookings | P |
| BR-22 | Prices entered VAT-inclusive for consumers (display), stored with explicit tax breakdown | P ⚖ |
| BR-23 | Coupons: one per order, non-stackable with partner vouchers unless configured | P |

## Customers
| BR-30 | Customer identity keyed by normalized mobile (E.164); duplicates merged by staff with audit | P |
| BR-31 | Minors (< configured age ⚖) must be linked to a guardian | P |
| BR-32 | Marketing messages only with recorded consent per channel | P (legal ⚖) |

## Memberships, wallet
| BR-40 | Membership plan types: time-based, session pack, credit pack | P (Playo "membership packages" R) |
| BR-41 | Wallet recharge creates liability; spending recognizes revenue at service date | P ⚖ |
| BR-42 | Wallet credit non-transferable, non-cashable except per refund policy | P ⚖ |

## Academies
| BR-50 | Academy contracts define recurring slots, rate, billing cycle (monthly in advance proposed) | P |
| BR-51 | Overdue > 30 days: alert manager; > 60 days: block new series (configurable) | P |

## Finance
| BR-60 | Currency AED; VAT standard rate configured in `tax_rates` (5% at time of writing ⚖) | P |
| BR-61 | Refund approval threshold AED 500 (configurable) | P |
| BR-62 | Cash variance tolerance AED 10 per session | P |

## Affiliates & partners
| BR-70 | Commission accrues when underlying booking is completed (not at payment) and reverses on refund | P |
| BR-71 | Attribution: last valid referral click within 30 days; self-referral forbidden | P |
| BR-72 | Partner vouchers recorded with voucher code + evidence; settlement per partner agreement | P |
