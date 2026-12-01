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
