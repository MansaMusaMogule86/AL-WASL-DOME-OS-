import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate } from "@/components/affiliates/affiliate-ui";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { EnumSelect, formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table, type StatusTone } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { listPartners, type PartnerRow } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("partnersTitle") };
}

const KINDS = ["voucher_program", "booking_platform", "discount_program", "corporate", "other"] as const;
const STATUS_TONE: Record<string, StatusTone> = { active: "success", paused: "warning", ended: "neutral" };

function PartnerFields({ idp, t, p }: { idp: string; t: Awaited<ReturnType<typeof getTranslations>>; p?: PartnerRow }) {
  return (
    <div className={formGrid}>
      <TextField id={`${idp}-name`} name="name" label={t("partnerName")} required maxLength={120} defaultValue={p?.name} />
      <EnumSelect id={`${idp}-kind`} name="kind" label={t("partnerKind")} values={KINDS} ns="affiliates.partnerKinds" defaultValue={p?.kind ?? "voucher_program"} />
      <TextField id={`${idp}-contact`} name="contactName" label={t("contactName")} maxLength={120} defaultValue={p?.contactName ?? ""} />
      <TextField id={`${idp}-phone`} name="phone" label={t("phone")} dir="ltr" maxLength={20} placeholder="+9714…" defaultValue={p?.phone ?? ""} />
      <TextField id={`${idp}-email`} name="email" type="email" label={t("email")} dir="ltr" maxLength={254} defaultValue={p?.email ?? ""} />
      <TextField id={`${idp}-web`} name="website" label={t("website")} dir="ltr" maxLength={254} placeholder="https://" defaultValue={p?.website ?? ""} />
      <TextField id={`${idp}-start`} name="agreementStart" type="date" label={t("agreementStart")} defaultValue={p?.agreementStart ?? ""} />
      <TextField id={`${idp}-end`} name="agreementEnd" type="date" label={t("agreementEnd")} defaultValue={p?.agreementEnd ?? ""} />
      <TextField id={`${idp}-terms`} name="terms" label={t("partnerTerms")} maxLength={4000} className="sm:col-span-2 lg:col-span-4" defaultValue={p?.terms ?? ""} />
    </div>
  );
}

/** Partner programmes (D-058, roadmap Phase 08 L0): who they are, their terms, what was redeemed and what they owe. */
export default async function PartnersPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const partners = await listPartners(actor);
  const manage = can(actor, "partners.manage");
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const today = businessDateOf(new Date());
  const active = partners.filter((p) => p.status === "active");
  const monthN = partners.reduce((a, p) => a + p.redemptionsMonth, 0);
  const owed = partners.reduce((a, p) => a + BigInt(p.receivableMinor), 0n);
  const given = partners.reduce((a, p) => a + BigInt(p.discountMinor), 0n);
  const in30 = addDays(today, 30);
  const endingSoon = (p: PartnerRow) => Boolean(p.agreementEnd && p.agreementEnd >= today && p.agreementEnd <= in30);
  const expired = (p: PartnerRow) => p.agreementEnd && p.agreementEnd < today;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="partners">
      <PageHeader title={t("partnersTitle")} subtitle={t("partnersSubtitle")}
        actions={<Link href={`/${locale}/app/affiliates/vouchers`} className={smallBtn}>{t("goVouchers")}</Link>} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t("ptActive")}>{active.length}</StatTile>
        <StatTile label={t("ptMonth")}>{monthN}</StatTile>
        <StatTile label={t("ptGiven")}>{m(given)}</StatTile>
        <StatTile label={t("ptOwed")} tone="success">{m(owed)}</StatTile>
      </div>

      <Panel>
        {partners.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noPartners")}</p> : (
          <Table>
            <caption className="sr-only">{t("partnersTitle")}</caption>
            <THead><TR><TH>{t("partnerName")}</TH><TH>{t("agreement")}</TH><TH className="text-end">{t("offersN")}</TH><TH className="text-end">{t("redemptions")}</TH><TH className="text-end">{t("ptGivenShort")}</TH><TH className="text-end">{t("ptOwedShort")}</TH><TH>{t("status")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{partners.map((p) => (
              <TR key={p.id} className={p.status === "ended" ? "opacity-60" : undefined}>
                <TD className="font-medium">{p.name}<span className="block text-xs font-normal text-muted-foreground">{t(`partnerKinds.${p.kind}`)}{p.contactName ? ` · ${p.contactName}` : ""}</span>
                  {p.phone ? <span className="block text-xs font-normal text-muted-foreground" dir="ltr">{p.phone}</span> : null}</TD>
                <TD className="whitespace-nowrap text-xs">{p.agreementStart ? fmtDate(p.agreementStart, locale) : "—"} → {p.agreementEnd ? fmtDate(p.agreementEnd, locale) : t("openEnded")}
                  {expired(p) ? <span className="block text-danger">{t("agreementExpired")}</span> : endingSoon(p) ? <span className="block text-warning">{t("agreementEndingSoon")}</span> : null}</TD>
                <TD className="text-end tabular-nums">{p.activeOffers}</TD>
                <TD className="text-end tabular-nums">{p.redemptionsTotal}<span className="block text-xs text-muted-foreground">{t("thisMonthN", { n: p.redemptionsMonth })}</span></TD>
                <TD className="text-end tabular-nums">{m(p.discountMinor)}</TD>
                <TD className="text-end font-semibold tabular-nums">{m(p.receivableMinor)}</TD>
                <TD><Badge tone={STATUS_TONE[p.status] ?? "neutral"} dot>{t(`partnerStatuses.${p.status}`)}</Badge>
                  {p.lastRedemption ? <span className="block text-xs text-muted-foreground">{t("lastUsed")}: {fmtWhen(p.lastRedemption, locale)}</span> : null}</TD>
                {manage ? (
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <MoreActions label={t("edit")}>
                        <AffiliateForm op="partner.update" back="app/affiliates/partners" locale={locale} className="grid w-[min(80vw,52rem)] gap-3" label={t("edit")}>
                          <input type="hidden" name="partnerId" value={p.id} />
                          <PartnerFields idp={`ep-${p.id.slice(0, 8)}`} t={t} p={p} />
                          <div><button type="submit" className={smallBtn}>{t("save")}</button></div>
                        </AffiliateForm>
                      </MoreActions>
                      {(["active", "paused", "ended"] as const).filter((s) => s !== p.status).map((s) => (
                        <AffiliateForm key={s} op="partner.status" back="app/affiliates/partners" locale={locale}>
                          <input type="hidden" name="partnerId" value={p.id} /><input type="hidden" name="status" value={s} />
                          <button type="submit" className={smallBtn}>{t(`setPartnerStatus.${s}`)}</button>
                        </AffiliateForm>
                      ))}
                    </div>
                  </TD>
                ) : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      {manage ? (
        <Panel>
          <AffiliateForm op="partner.create" back="app/affiliates/partners" locale={locale} className="grid gap-3 p-3" label={t("newPartner")}>
            <h2 className="font-medium">{t("newPartner")}</h2>
            <PartnerFields idp="np" t={t} />
            <div><button type="submit" className={submitBtn}>{t("addPartner")}</button></div>
          </AffiliateForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("partnersFootnote")}</p>
    </div>
  );
}
