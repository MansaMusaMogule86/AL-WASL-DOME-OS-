import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";

/** Affiliates & commissions read models (D-058). RLS does the scoping; every query is also filtered by organization. */
type Row = Record<string, unknown>;
const run = (actor: StaffActor, q: SQL) => asCurrentUser(actor.claims, async (tx) => (await tx.execute(q)) as unknown as Row[]);
const org = (a: StaffActor) => sql`${a.organization.organizationId}::uuid`;
const str = (v: unknown) => (v == null ? null : String(v));

export interface AffiliateRow {
  id: string; displayName: string; category: string; contactName: string | null; phone: string | null; email: string | null;
  status: string; payoutMethod: string; joinedOn: string; notes: string | null; isDemo: boolean;
}
const toAffiliate = (r: Row): AffiliateRow => ({
  id: String(r.id), displayName: String(r.display_name), category: String(r.category), contactName: str(r.contact_name),
  phone: str(r.phone), email: str(r.email), status: String(r.status), payoutMethod: String(r.payout_method),
  joinedOn: String(r.joined_on).slice(0, 10), notes: str(r.notes), isDemo: Boolean(r.is_demo),
});

export async function listAffiliates(actor: StaffActor, f: { status?: string; category?: string; q?: string } = {}) {
  const rows = await run(actor, sql`
    select a.* from app.affiliates a
     where a.organization_id = ${org(actor)}
       ${f.status ? sql`and a.status = ${f.status}` : sql``}
       ${f.category ? sql`and a.category = ${f.category}` : sql``}
       ${f.q ? sql`and (a.display_name ilike ${"%" + f.q + "%"} or coalesce(a.contact_name,'') ilike ${"%" + f.q + "%"} or coalesce(a.phone,'') ilike ${"%" + f.q + "%"})` : sql``}
     order by (a.status = 'active') desc, lower(a.display_name)`);
  return rows.map(toAffiliate);
}

export async function affiliateCounts(actor: StaffActor) {
  const [r] = await run(actor, sql`select count(*)::int as total, count(*) filter (where status = 'active')::int as active,
      count(*) filter (where status = 'suspended')::int as suspended from app.affiliates where organization_id = ${org(actor)}`);
  return { total: Number(r?.total ?? 0), active: Number(r?.active ?? 0), suspended: Number(r?.suspended ?? 0) };
}

export async function getAffiliate(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`select * from app.affiliates where id = ${id}::uuid and organization_id = ${org(actor)}`);
  return r ? toAffiliate(r) : null;
}

// ---------------------------------------------------------------- commission rules
export interface RuleVersion {
  id: string; version: number; kind: string; rateBps: number | null; amountMinor: string | null; currency: string; appliesTo: string;
  capMinor: string | null; minBaseMinor: string | null; vatBp: number; effectiveFrom: string; note: string | null; createdAt: string;
}
export interface RuleRow {
  id: string; name: string; scope: string; affiliateId: string | null; affiliateName: string | null; category: string | null; active: boolean;
  versions: RuleVersion[]; current: RuleVersion | null; next: RuleVersion | null;
}

export async function listCommissionRules(actor: StaffActor, today: string): Promise<RuleRow[]> {
  const rules = await run(actor, sql`select r.*, a.display_name from app.commission_rules r left join app.affiliates a on a.id = r.affiliate_id
    where r.organization_id = ${org(actor)} order by r.active desc, case r.scope when 'global' then 0 when 'category' then 1 else 2 end, lower(r.name)`);
  const versions = await run(actor, sql`select * from app.commission_rule_versions where organization_id = ${org(actor)} order by rule_id, version desc`);
  return rules.map((r) => {
    const vs: RuleVersion[] = versions.filter((v) => String(v.rule_id) === String(r.id)).map((v) => ({
      id: String(v.id), version: Number(v.version), kind: String(v.kind), rateBps: v.rate_bps == null ? null : Number(v.rate_bps),
      amountMinor: str(v.amount_minor), currency: String(v.currency), appliesTo: String(v.applies_to), capMinor: str(v.cap_minor),
      minBaseMinor: str(v.min_base_minor), vatBp: Number(v.vat_bp), effectiveFrom: String(v.effective_from).slice(0, 10), note: str(v.note),
      createdAt: new Date(String(v.created_at)).toISOString(),
    }));
    return {
      id: String(r.id), name: String(r.name), scope: String(r.scope), affiliateId: str(r.affiliate_id), affiliateName: str(r.display_name),
      category: str(r.category), active: Boolean(r.active), versions: vs,
      current: vs.find((v) => v.effectiveFrom <= today) ?? null,
      next: [...vs].reverse().find((v) => v.effectiveFrom > today) ?? null,
    };
  });
}

export async function affiliateOptions(actor: StaffActor) {
  const rows = await run(actor, sql`select id, display_name, category, status from app.affiliates where organization_id = ${org(actor)}
    order by (status = 'active') desc, lower(display_name)`);
  return rows.map((r) => ({ id: String(r.id), name: String(r.display_name), category: String(r.category), status: String(r.status) }));
}

export async function previewCommission(actor: StaffActor, affiliateId: string, grossMinor: bigint) {
  const [r] = await run(actor, sql`select p.*, r.name from app.preview_commission(${affiliateId}::uuid, ${grossMinor.toString()}::bigint) p
    join app.commission_rule_versions v on v.id = p.version_id join app.commission_rules r on r.id = v.rule_id`);
  return r ? { ruleName: String(r.name), baseMinor: String(r.base_minor), amountMinor: String(r.amount_minor) } : null;
}

// ---------------------------------------------------------------- referral codes
export async function listReferralCodes(actor: StaffActor) {
  const rows = await run(actor, sql`
    select l.*, a.display_name, a.status as affiliate_status,
           (select count(*)::int from app.booking_referrals r where r.link_id = l.id) as uses,
           (select max(r.recorded_at) from app.booking_referrals r where r.link_id = l.id) as last_used
      from app.affiliate_links l join app.affiliates a on a.id = l.affiliate_id
     where l.organization_id = ${org(actor)}
     order by l.active desc, lower(a.display_name), l.code`);
  return rows.map((r) => ({
    id: String(r.id), affiliateId: String(r.affiliate_id), affiliateName: String(r.display_name), affiliateStatus: String(r.affiliate_status),
    code: String(r.code), campaign: str(r.campaign), active: Boolean(r.active), expiresOn: r.expires_on ? String(r.expires_on).slice(0, 10) : null,
    uses: Number(r.uses), lastUsed: r.last_used ? new Date(String(r.last_used)).toISOString() : null,
  }));
}

export async function listBookingReferrals(actor: StaffActor, limit = 50) {
  const rows = await run(actor, sql`
    select r.id, r.recorded_at, r.note, a.display_name, l.code, b.reference, b.status, b.price_total_minor, b.currency,
           lower(b.period) as starts_at, fr.name_en as resource_en, fr.name_ar as resource_ar, p.full_name as staff_name
      from app.booking_referrals r join app.affiliates a on a.id = r.affiliate_id join app.affiliate_links l on l.id = r.link_id
      join app.bookings b on b.id = r.booking_id join app.facility_resources fr on fr.id = b.resource_id
      left join app.profiles p on p.id = r.recorded_by
     where r.organization_id = ${org(actor)} order by r.recorded_at desc limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id), recordedAt: new Date(String(r.recorded_at)).toISOString(), note: str(r.note), affiliateName: String(r.display_name),
    code: String(r.code), reference: String(r.reference), status: String(r.status), priceMinor: String(r.price_total_minor ?? "0"),
    currency: String(r.currency ?? "AED"), startsAt: new Date(String(r.starts_at)).toISOString(), resourceEn: String(r.resource_en),
    resourceAr: str(r.resource_ar), staffName: str(r.staff_name),
  }));
}

// ---------------------------------------------------------------- commission ledger
export interface CommissionRow {
  id: string; affiliateId: string; affiliateName: string; reference: string; resourceEn: string; resourceAr: string | null; startsAt: string;
  bookingMinor: string; baseMinor: string; amountMinor: string; adjustmentsMinor: string; effectiveMinor: string; currency: string;
  status: string; earnedOn: string; ruleName: string; ruleKind: string; rateBps: number | null; code: string | null;
  decidedBy: string | null; decidedAt: string | null; rejectedReason: string | null;
}

export async function listCommissions(actor: StaffActor, f: { status?: string; affiliateId?: string; month?: string } = {}) {
  const rows = await run(actor, sql`
    select c.*, a.display_name, b.reference, lower(b.period) as starts_at, b.price_total_minor, fr.name_en as resource_en, fr.name_ar as resource_ar,
           r.name as rule_name, v.kind as rule_kind, v.rate_bps, l.code, p.full_name as decided_name
      from app.commission_ledger c join app.affiliates a on a.id = c.affiliate_id join app.bookings b on b.id = c.booking_id
      join app.facility_resources fr on fr.id = b.resource_id
      join app.commission_rule_versions v on v.id = c.rule_version_id join app.commission_rules r on r.id = v.rule_id
      left join app.affiliate_links l on l.id = c.link_id left join app.profiles p on p.id = c.decided_by
     where c.organization_id = ${org(actor)}
       ${f.status ? sql`and c.status = ${f.status}` : sql``}
       ${f.affiliateId ? sql`and c.affiliate_id = ${f.affiliateId}::uuid` : sql``}
       ${f.month ? sql`and to_char(c.earned_on, 'YYYY-MM') = ${f.month}` : sql``}
     order by c.earned_on desc, c.created_at desc limit 300`);
  return rows.map((r): CommissionRow => ({
    id: String(r.id), affiliateId: String(r.affiliate_id), affiliateName: String(r.display_name), reference: String(r.reference),
    resourceEn: String(r.resource_en), resourceAr: str(r.resource_ar), startsAt: new Date(String(r.starts_at)).toISOString(),
    bookingMinor: String(r.price_total_minor), baseMinor: String(r.base_minor), amountMinor: String(r.amount_minor),
    adjustmentsMinor: String(r.adjustments_minor), effectiveMinor: String(r.effective_minor), currency: String(r.currency),
    status: String(r.status), earnedOn: String(r.earned_on).slice(0, 10), ruleName: String(r.rule_name), ruleKind: String(r.rule_kind),
    rateBps: r.rate_bps == null ? null : Number(r.rate_bps), code: str(r.code), decidedBy: str(r.decided_name),
    decidedAt: r.decided_at ? new Date(String(r.decided_at)).toISOString() : null, rejectedReason: str(r.rejected_reason),
  }));
}

export async function commissionTotals(actor: StaffActor) {
  const rows = await run(actor, sql`select status, count(*)::int as n, coalesce(sum(effective_minor), 0)::bigint as total
    from app.commission_ledger where organization_id = ${org(actor)} group by status`);
  const by = (s: string) => rows.find((r) => r.status === s);
  const t = (s: string) => ({ count: Number(by(s)?.n ?? 0), minor: String(by(s)?.total ?? "0") });
  return { pending: t("pending"), approved: t("approved"), paid: t("paid"), rejected: t("rejected") };
}

export async function expectedCommissions(actor: StaffActor) {
  const rows = await run(actor, sql`select * from app.expected_commissions(${org(actor)})`);
  return rows.map((r) => ({
    bookingId: String(r.booking_id), reference: String(r.reference), startsAt: new Date(String(r.starts_at)).toISOString(), status: String(r.status),
    priceMinor: String(r.price_minor), affiliateName: String(r.affiliate_name), code: String(r.code), expectedMinor: String(r.expected_minor),
  }));
}

export async function commissionMonths(actor: StaffActor) {
  const rows = await run(actor, sql`select distinct to_char(earned_on, 'YYYY-MM') as m from app.commissions where organization_id = ${org(actor)} order by 1 desc`);
  return rows.map((r) => String(r.m));
}

// ---------------------------------------------------------------- payouts
export interface PayoutRow {
  id: string; number: string; affiliateId: string; affiliateName: string; payoutMethodPref: string; periodEnd: string; totalMinor: string;
  currency: string; status: string; items: number; createdBy: string | null; createdAt: string;
  firstApprovedBy: string | null; firstApprovedById: string | null; firstApprovedAt: string | null;
  secondApprovedBy: string | null; secondApprovedAt: string | null;
  paidOn: string | null; paidMethod: string | null; paidReference: string | null; cancelledReason: string | null;
}
const toPayout = (r: Row): PayoutRow => ({
  id: String(r.id), number: String(r.number), affiliateId: String(r.affiliate_id), affiliateName: String(r.display_name),
  payoutMethodPref: String(r.payout_method), periodEnd: String(r.period_end).slice(0, 10), totalMinor: String(r.total_minor),
  currency: String(r.currency), status: String(r.status), items: Number(r.items ?? 0), createdBy: str(r.created_name),
  createdAt: new Date(String(r.created_at)).toISOString(), firstApprovedBy: str(r.first_name), firstApprovedById: str(r.first_approved_by),
  firstApprovedAt: r.first_approved_at ? new Date(String(r.first_approved_at)).toISOString() : null,
  secondApprovedBy: str(r.second_name), secondApprovedAt: r.second_approved_at ? new Date(String(r.second_approved_at)).toISOString() : null,
  paidOn: r.paid_on ? String(r.paid_on).slice(0, 10) : null, paidMethod: str(r.paid_method), paidReference: str(r.paid_reference),
  cancelledReason: str(r.cancelled_reason),
});
const payoutSelect = sql`select p.*, a.display_name, a.payout_method,
    (select count(*)::int from app.affiliate_payout_items i where i.payout_id = p.id and (i.active or p.status = 'cancelled')) as items,
    pc.full_name as created_name, p1.full_name as first_name, p2.full_name as second_name
  from app.affiliate_payouts p join app.affiliates a on a.id = p.affiliate_id
  left join app.profiles pc on pc.id = p.created_by left join app.profiles p1 on p1.id = p.first_approved_by
  left join app.profiles p2 on p2.id = p.second_approved_by`;

export async function listPayouts(actor: StaffActor, status?: string) {
  const rows = await run(actor, sql`${payoutSelect} where p.organization_id = ${org(actor)} ${status ? sql`and p.status = ${status}` : sql``}
    order by case p.status when 'draft' then 0 when 'approved' then 1 when 'paid' then 2 else 3 end, p.created_at desc limit 200`);
  return rows.map(toPayout);
}

export async function getPayout(actor: StaffActor, id: string) {
  const [r] = await run(actor, sql`${payoutSelect} where p.id = ${id}::uuid and p.organization_id = ${org(actor)}`);
  if (!r) return null;
  const items = await run(actor, sql`
    select i.amount_minor, i.active, c.earned_on, c.base_minor, b.reference, lower(b.period) as starts_at, fr.name_en, fr.name_ar, r.name as rule_name
      from app.affiliate_payout_items i join app.commissions c on c.id = i.commission_id join app.bookings b on b.id = c.booking_id
      join app.facility_resources fr on fr.id = b.resource_id
      join app.commission_rule_versions v on v.id = c.rule_version_id join app.commission_rules r on r.id = v.rule_id
     where i.payout_id = ${id}::uuid order by c.earned_on, b.reference`);
  return {
    payout: toPayout(r),
    items: items.map((i) => ({ amountMinor: String(i.amount_minor), active: Boolean(i.active), earnedOn: String(i.earned_on).slice(0, 10),
      baseMinor: String(i.base_minor), reference: String(i.reference), startsAt: new Date(String(i.starts_at)).toISOString(),
      resourceEn: String(i.name_en), resourceAr: str(i.name_ar), ruleName: String(i.rule_name) })),
  };
}

/** Approved commissions not yet in a live payout, per affiliate (what the next payout run would include). */
export async function payableBalances(actor: StaffActor) {
  const rows = await run(actor, sql`
    select a.id, a.display_name, a.status, a.payout_method, count(*)::int as n, sum(l.effective_minor)::bigint as total, max(l.earned_on) as last_earned
      from app.commission_ledger l join app.affiliates a on a.id = l.affiliate_id
     where l.organization_id = ${org(actor)} and l.status = 'approved'
       and not exists (select 1 from app.affiliate_payout_items i where i.commission_id = l.id and i.active)
     group by a.id, a.display_name, a.status, a.payout_method order by sum(l.effective_minor) desc`);
  const [s] = await run(actor, sql`select min_payout_minor from app.affiliate_settings where organization_id = ${org(actor)}`);
  return {
    minPayoutMinor: String(s?.min_payout_minor ?? "10000"),
    balances: rows.map((r) => ({ affiliateId: String(r.id), name: String(r.display_name), status: String(r.status), payoutMethod: String(r.payout_method),
      count: Number(r.n), totalMinor: String(r.total), lastEarned: String(r.last_earned).slice(0, 10) })),
  };
}

// ---------------------------------------------------------------- overview
export interface TopAffiliate { id: string; name: string; category: string; bookings: number; valueMinor: string; commissionMinor: string }
export interface AffiliateSummary {
  activeAffiliates: number; totalAffiliates: number; activeCodes: number;
  referredMonth: number; referredValueMonthMinor: string; earnedMonthMinor: string;
  pendingCount: number; pendingMinor: string; owedMinor: string; paidYtdMinor: string; expectedMinor: string;
  payoutsDraft: number; payoutsAwaitingSecond: number; payoutsToPay: number; readyToPayAffiliates: number; minPayoutMinor: string;
  dormant: { id: string; name: string }[]; expiringCodes: { code: string; affiliateName: string; expiresOn: string }[];
  top: Record<"today" | "week" | "month", TopAffiliate[]>;
  recent: { reference: string; affiliateName: string; code: string; status: string; recordedAt: string }[];
}

/** One round-trip summary for the affiliate overview and the dashboard widgets. Dubai dates. */
export async function affiliateSummary(actor: StaffActor): Promise<AffiliateSummary> {
  const o = org(actor);
  const today = sql`(now() at time zone 'Asia/Dubai')::date`;
  const [k] = await run(actor, sql`
    select
      (select count(*)::int from app.affiliates where organization_id = ${o} and status = 'active') as active_affiliates,
      (select count(*)::int from app.affiliates where organization_id = ${o}) as total_affiliates,
      (select count(*)::int from app.affiliate_links l join app.affiliates a on a.id = l.affiliate_id
        where l.organization_id = ${o} and l.active and a.status = 'active' and (l.expires_on is null or l.expires_on >= ${today})) as active_codes,
      (select count(*)::int from app.booking_referrals r join app.bookings b on b.id = r.booking_id
        where r.organization_id = ${o} and b.status not in ('cancelled','expired')
          and date_trunc('month', (lower(b.period) at time zone 'Asia/Dubai')) = date_trunc('month', ${today}::timestamp)) as referred_month,
      (select coalesce(sum(b.price_total_minor), 0)::bigint from app.booking_referrals r join app.bookings b on b.id = r.booking_id
        where r.organization_id = ${o} and b.status not in ('cancelled','expired','no_show')
          and date_trunc('month', (lower(b.period) at time zone 'Asia/Dubai')) = date_trunc('month', ${today}::timestamp)) as referred_value_month,
      (select coalesce(sum(effective_minor), 0)::bigint from app.commission_ledger where organization_id = ${o} and status <> 'rejected'
          and date_trunc('month', earned_on) = date_trunc('month', ${today}::timestamp)) as earned_month,
      (select count(*)::int from app.commissions where organization_id = ${o} and status = 'pending') as pending_count,
      (select coalesce(sum(effective_minor), 0)::bigint from app.commission_ledger where organization_id = ${o} and status = 'pending') as pending_minor,
      (select coalesce(sum(effective_minor), 0)::bigint from app.commission_ledger where organization_id = ${o} and status = 'approved') as owed_minor,
      (select coalesce(sum(total_minor), 0)::bigint from app.affiliate_payouts where organization_id = ${o} and status = 'paid'
          and extract(year from paid_on) = extract(year from ${today})) as paid_ytd,
      (select count(*)::int from app.affiliate_payouts where organization_id = ${o} and status = 'draft' and first_approved_at is null) as payouts_draft,
      (select count(*)::int from app.affiliate_payouts where organization_id = ${o} and status = 'draft' and first_approved_at is not null) as payouts_second,
      (select count(*)::int from app.affiliate_payouts where organization_id = ${o} and status = 'approved') as payouts_to_pay,
      coalesce((select min_payout_minor from app.affiliate_settings where organization_id = ${o}), 10000) as min_payout`);
  const [ready] = await run(actor, sql`
    select count(*)::int as n from (
      select l.affiliate_id from app.commission_ledger l join app.affiliates a on a.id = l.affiliate_id and a.status = 'active'
       where l.organization_id = ${o} and l.status = 'approved'
         and not exists (select 1 from app.affiliate_payout_items i where i.commission_id = l.id and i.active)
       group by l.affiliate_id having sum(l.effective_minor) >= ${String(k?.min_payout ?? 10000)}::bigint) x`);
  const expected = await run(actor, sql`select coalesce(sum(expected_minor), 0)::bigint as v from app.expected_commissions(${o})`);
  const dormant = await run(actor, sql`
    select a.id, a.display_name from app.affiliates a
     where a.organization_id = ${o} and a.status = 'active' and a.joined_on < ${today} - 30
       and not exists (select 1 from app.booking_referrals r where r.affiliate_id = a.id and r.recorded_at > now() - interval '30 days')
     order by lower(a.display_name) limit 5`);
  const expiring = await run(actor, sql`
    select l.code, a.display_name, l.expires_on from app.affiliate_links l join app.affiliates a on a.id = l.affiliate_id
     where l.organization_id = ${o} and l.active and l.expires_on between ${today} and ${today} + 14 order by l.expires_on limit 5`);
  const topFor = async (from: SQL) => (await run(actor, sql`
    select a.id, a.display_name, a.category, count(*)::int as bookings, coalesce(sum(b.price_total_minor), 0)::bigint as value,
           coalesce(sum(c.effective_minor) filter (where c.status <> 'rejected'), 0)::bigint as commission
      from app.booking_referrals r join app.bookings b on b.id = r.booking_id join app.affiliates a on a.id = r.affiliate_id
      left join app.commission_ledger c on c.booking_id = b.id and c.status <> 'rejected'
     where r.organization_id = ${o} and b.status not in ('cancelled','expired','no_show')
       and (lower(b.period) at time zone 'Asia/Dubai')::date >= ${from} and (lower(b.period) at time zone 'Asia/Dubai')::date <= ${today}
     group by a.id, a.display_name, a.category order by value desc, bookings desc limit 5`)).map((r): TopAffiliate => ({
    id: String(r.id), name: String(r.display_name), category: String(r.category), bookings: Number(r.bookings),
    valueMinor: String(r.value), commissionMinor: String(r.commission) }));
  const [tDay, tWeek, tMonth] = await Promise.all([topFor(today), topFor(sql`${today} - 6`), topFor(sql`date_trunc('month', ${today}::timestamp)::date`)]);
  const recent = await run(actor, sql`
    select b.reference, a.display_name, l.code, b.status, r.recorded_at from app.booking_referrals r join app.bookings b on b.id = r.booking_id
      join app.affiliates a on a.id = r.affiliate_id join app.affiliate_links l on l.id = r.link_id
     where r.organization_id = ${o} order by r.recorded_at desc limit 6`);
  return {
    activeAffiliates: Number(k?.active_affiliates ?? 0), totalAffiliates: Number(k?.total_affiliates ?? 0), activeCodes: Number(k?.active_codes ?? 0),
    referredMonth: Number(k?.referred_month ?? 0), referredValueMonthMinor: String(k?.referred_value_month ?? "0"), earnedMonthMinor: String(k?.earned_month ?? "0"),
    pendingCount: Number(k?.pending_count ?? 0), pendingMinor: String(k?.pending_minor ?? "0"), owedMinor: String(k?.owed_minor ?? "0"),
    paidYtdMinor: String(k?.paid_ytd ?? "0"), expectedMinor: String(expected[0]?.v ?? "0"),
    payoutsDraft: Number(k?.payouts_draft ?? 0), payoutsAwaitingSecond: Number(k?.payouts_second ?? 0), payoutsToPay: Number(k?.payouts_to_pay ?? 0),
    readyToPayAffiliates: Number(ready?.n ?? 0), minPayoutMinor: String(k?.min_payout ?? "10000"),
    dormant: dormant.map((d) => ({ id: String(d.id), name: String(d.display_name) })),
    expiringCodes: expiring.map((e) => ({ code: String(e.code), affiliateName: String(e.display_name), expiresOn: String(e.expires_on).slice(0, 10) })),
    top: { today: tDay, week: tWeek, month: tMonth },
    recent: recent.map((r) => ({ reference: String(r.reference), affiliateName: String(r.display_name), code: String(r.code), status: String(r.status),
      recordedAt: new Date(String(r.recorded_at)).toISOString() })),
  };
}

// ---------------------------------------------------------------- performance analytics
export interface PerfRow {
  id: string; name: string; category: string; status: string; referred: number; played: number; lost: number; upcoming: number;
  valueMinor: string; earnedMinor: string; paidMinor: string; lastReferral: string | null;
}

/** Per-affiliate performance over [from, to] (Dubai dates, by booking date). Read-only. */
export async function affiliatePerformance(actor: StaffActor, from: string, to: string) {
  const o = org(actor);
  const inRange = sql`(lower(b.period) at time zone 'Asia/Dubai')::date between ${from}::date and ${to}::date`;
  const rows = await run(actor, sql`
    select a.id, a.display_name, a.category, a.status,
           count(b.id)::int as referred,
           count(b.id) filter (where b.status = 'completed')::int as played,
           count(b.id) filter (where b.status in ('cancelled','no_show','expired'))::int as lost,
           count(b.id) filter (where b.status in ('held','pending_payment','confirmed','checked_in'))::int as upcoming,
           coalesce(sum(b.price_total_minor) filter (where b.status not in ('cancelled','no_show','expired')), 0)::bigint as value,
           coalesce(sum(c.effective_minor) filter (where c.status <> 'rejected'), 0)::bigint as earned,
           coalesce(sum(c.effective_minor) filter (where c.status = 'paid'), 0)::bigint as paid,
           max(r.recorded_at) as last_referral
      from app.affiliates a
      left join app.booking_referrals r on r.affiliate_id = a.id
      left join app.bookings b on b.id = r.booking_id and ${inRange}
      left join app.commission_ledger c on c.booking_id = b.id and c.status <> 'rejected'
     where a.organization_id = ${o}
     group by a.id, a.display_name, a.category, a.status
     order by value desc, referred desc, lower(a.display_name)`);
  const affiliates = rows.map((r): PerfRow => ({
    id: String(r.id), name: String(r.display_name), category: String(r.category), status: String(r.status), referred: Number(r.referred),
    played: Number(r.played), lost: Number(r.lost), upcoming: Number(r.upcoming), valueMinor: String(r.value), earnedMinor: String(r.earned),
    paidMinor: String(r.paid), lastReferral: r.last_referral ? new Date(String(r.last_referral)).toISOString() : null,
  }));

  const months = await run(actor, sql`
    with m as (select generate_series(date_trunc('month', ${to}::date) - interval '5 months', date_trunc('month', ${to}::date), interval '1 month')::date as m)
    select to_char(m.m, 'YYYY-MM') as month,
           (select count(*)::int from app.booking_referrals r join app.bookings b on b.id = r.booking_id
             where r.organization_id = ${o} and b.status not in ('cancelled','no_show','expired')
               and date_trunc('month', (lower(b.period) at time zone 'Asia/Dubai')) = m.m) as bookings,
           (select coalesce(sum(b.price_total_minor), 0)::bigint from app.booking_referrals r join app.bookings b on b.id = r.booking_id
             where r.organization_id = ${o} and b.status not in ('cancelled','no_show','expired')
               and date_trunc('month', (lower(b.period) at time zone 'Asia/Dubai')) = m.m) as value,
           (select coalesce(sum(effective_minor), 0)::bigint from app.commission_ledger
             where organization_id = ${o} and status <> 'rejected' and date_trunc('month', earned_on) = m.m) as commission
      from m order by m.m`);

  const breakdown = async (key: SQL) => (await run(actor, sql`
    select ${key} as k, count(*)::int as n, coalesce(sum(b.price_total_minor), 0)::bigint as value
      from app.booking_referrals r join app.bookings b on b.id = r.booking_id join app.affiliates a on a.id = r.affiliate_id
      join app.affiliate_links l on l.id = r.link_id join app.facility_resources fr on fr.id = b.resource_id
     where r.organization_id = ${o} and b.status not in ('cancelled','no_show','expired') and ${inRange}
     group by 1 order by 3 desc, 2 desc limit 8`)).map((r) => ({ key: String(r.k), count: Number(r.n), valueMinor: String(r.value) }));
  const [byCategory, byCode, byResource] = await Promise.all([
    breakdown(sql`a.category`), breakdown(sql`l.code || coalesce(' · ' || l.campaign, '')`), breakdown(sql`fr.name_en`),
  ]);

  return {
    affiliates,
    months: months.map((r) => ({ month: String(r.month), bookings: Number(r.bookings), valueMinor: String(r.value), commissionMinor: String(r.commission) })),
    byCategory, byCode, byResource,
  };
}

// ---------------------------------------------------------------- partners & vouchers
export interface PartnerRow {
  id: string; name: string; kind: string; status: string; contactName: string | null; phone: string | null; email: string | null; website: string | null;
  agreementStart: string | null; agreementEnd: string | null; terms: string | null; activeOffers: number; redemptionsMonth: number;
  redemptionsTotal: number; discountMinor: string; receivableMinor: string; lastRedemption: string | null;
}

export async function listPartners(actor: StaffActor) {
  const rows = await run(actor, sql`
    select p.*,
      (select count(*)::int from app.partner_offers o where o.partner_id = p.id and o.active) as active_offers,
      (select count(*)::int from app.voucher_redemptions r where r.partner_id = p.id and r.voided_at is null
        and date_trunc('month', r.redeemed_at at time zone 'Asia/Dubai') = date_trunc('month', now() at time zone 'Asia/Dubai')) as month_n,
      (select count(*)::int from app.voucher_redemptions r where r.partner_id = p.id and r.voided_at is null) as total_n,
      (select coalesce(sum(discount_minor), 0)::bigint from app.voucher_redemptions r where r.partner_id = p.id and r.voided_at is null) as discount,
      (select coalesce(sum(receivable_minor), 0)::bigint from app.voucher_redemptions r where r.partner_id = p.id and r.voided_at is null) as receivable,
      (select max(redeemed_at) from app.voucher_redemptions r where r.partner_id = p.id and r.voided_at is null) as last_at
      from app.partners p where p.organization_id = ${org(actor)}
     order by case p.status when 'active' then 0 when 'paused' then 1 else 2 end, lower(p.name)`);
  return rows.map((r): PartnerRow => ({
    id: String(r.id), name: String(r.name), kind: String(r.kind), status: String(r.status), contactName: str(r.contact_name), phone: str(r.phone),
    email: str(r.email), website: str(r.website), agreementStart: r.agreement_start ? String(r.agreement_start).slice(0, 10) : null,
    agreementEnd: r.agreement_end ? String(r.agreement_end).slice(0, 10) : null, terms: str(r.terms), activeOffers: Number(r.active_offers),
    redemptionsMonth: Number(r.month_n), redemptionsTotal: Number(r.total_n), discountMinor: String(r.discount), receivableMinor: String(r.receivable),
    lastRedemption: r.last_at ? new Date(String(r.last_at)).toISOString() : null,
  }));
}

export interface OfferRow {
  id: string; partnerId: string; partnerName: string; partnerStatus: string; titleEn: string; titleAr: string | null; offerType: string;
  percentBps: number | null; valueMinor: string | null; partnerPaysMinor: string | null; requiresCode: boolean; validFrom: string | null;
  validTo: string | null; maxRedemptions: number | null; used: number; terms: string | null; active: boolean;
}

export async function listOffers(actor: StaffActor) {
  const rows = await run(actor, sql`
    select o.*, p.name as partner_name, p.status as partner_status,
           (select count(*)::int from app.voucher_redemptions r where r.offer_id = o.id and r.voided_at is null) as used
      from app.partner_offers o join app.partners p on p.id = o.partner_id
     where o.organization_id = ${org(actor)} order by o.active desc, lower(p.name), lower(o.title_en)`);
  return rows.map((r): OfferRow => ({
    id: String(r.id), partnerId: String(r.partner_id), partnerName: String(r.partner_name), partnerStatus: String(r.partner_status),
    titleEn: String(r.title_en), titleAr: str(r.title_ar), offerType: String(r.offer_type), percentBps: r.percent_bps == null ? null : Number(r.percent_bps),
    valueMinor: str(r.value_minor), partnerPaysMinor: str(r.partner_pays_minor), requiresCode: Boolean(r.requires_code),
    validFrom: r.valid_from ? String(r.valid_from).slice(0, 10) : null, validTo: r.valid_to ? String(r.valid_to).slice(0, 10) : null,
    maxRedemptions: r.max_redemptions == null ? null : Number(r.max_redemptions), used: Number(r.used), terms: str(r.terms), active: Boolean(r.active),
  }));
}

export async function listRedemptions(actor: StaffActor, limit = 50) {
  const rows = await run(actor, sql`
    select r.*, o.title_en, o.title_ar, p.name as partner_name, b.reference, s.full_name as staff_name
      from app.voucher_redemptions r join app.partner_offers o on o.id = r.offer_id join app.partners p on p.id = r.partner_id
      left join app.bookings b on b.id = r.booking_id left join app.profiles s on s.id = r.redeemed_by
     where r.organization_id = ${org(actor)} order by r.redeemed_at desc limit ${limit}`);
  return rows.map((r) => ({
    id: String(r.id), offerEn: String(r.title_en), offerAr: str(r.title_ar), partnerName: String(r.partner_name), code: str(r.voucher_code),
    reference: str(r.reference), customerName: str(r.customer_name), customerPhone: str(r.customer_phone), discountMinor: String(r.discount_minor),
    receivableMinor: String(r.receivable_minor), note: str(r.note), staffName: str(r.staff_name),
    redeemedAt: new Date(String(r.redeemed_at)).toISOString(), voided: r.voided_at != null, voidReason: str(r.void_reason),
  }));
}
