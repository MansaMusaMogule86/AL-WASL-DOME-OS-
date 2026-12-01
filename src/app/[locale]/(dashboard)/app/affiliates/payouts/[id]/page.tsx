import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate, PAYOUT_TONE } from "@/components/affiliates/affiliate-ui";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { dangerBtn, formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { getPayout } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("payoutTitle") };
}

/** One payout: its statement (printable), the two approvals, and recording the transfer. */
export default async function PayoutPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const data = await getPayout(actor, id);
  if (!data) notFound();
  const { payout: p, items } = data;
  const sp = await searchParams;
  const approve = can(actor, "payouts.approve");
  const request = can(actor, "payouts.request");
  const here = `app/affiliates/payouts/${p.id}`;
  const m = (minor: string) => formatMoney(money(BigInt(minor), isCurrencyCode(p.currency) ? p.currency : "AED"), locale);
  const iApproved = p.firstApprovedById === actor.userId;
  const live = items.filter((i) => i.active || p.status === "cancelled");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-payout">
      <PageHeader title={<span dir="ltr">{p.number}</span>} subtitle={`${p.affiliateName} · ${t("upTo")} ${fmtDate(p.periodEnd, locale)}`}
        actions={<><Badge tone={PAYOUT_TONE[p.status] ?? "neutral"} dot>{t(`payoutStatuses.${p.status}`)}</Badge>
          <Link href={`/${locale}/app/affiliates/payouts`} className={`${smallBtn} print:hidden`}>{t("backToPayouts")}</Link></>} />
      <BookingNotice sp={sp} />

      <Panel className="grid gap-3 p-3 text-sm sm:grid-cols-4">
        <div><span className="block text-xs text-muted-foreground">{t("total")}</span><span className="text-xl font-semibold tabular-nums">{m(p.totalMinor)}</span></div>
        <div><span className="block text-xs text-muted-foreground">{t("commissionsCount")}</span>{live.length}</div>
        <div><span className="block text-xs text-muted-foreground">{t("payoutMethod")}</span>{t(`payoutMethods.${p.payoutMethodPref}`)}</div>
        <div><span className="block text-xs text-muted-foreground">{t("preparedBy")}</span>{p.createdBy ?? "—"} · {fmtWhen(p.createdAt, locale)}</div>
      </Panel>

      <Panel className="grid gap-3 p-3">
        <h2 className="font-medium">{t("approvals")}</h2>
        <ol className="grid gap-2 text-sm sm:grid-cols-3">
          <li className="rounded-control border p-2"><span className="block text-xs text-muted-foreground">{t("step1")}</span>
            {p.firstApprovedAt ? <>{p.firstApprovedBy ?? t("approvedBySomeone")} · {fmtWhen(p.firstApprovedAt, locale)}</> : t("waiting")}</li>
          <li className="rounded-control border p-2"><span className="block text-xs text-muted-foreground">{t("step2")}</span>
            {p.secondApprovedAt ? <>{p.secondApprovedBy ?? t("approvedBySomeone")} · {fmtWhen(p.secondApprovedAt, locale)}</> : t("waiting")}</li>
          <li className="rounded-control border p-2"><span className="block text-xs text-muted-foreground">{t("step3")}</span>
            {p.status === "paid" ? <>{fmtDate(p.paidOn!, locale)} · {t(`paidMethods.${p.paidMethod}`)}{p.paidReference ? ` · ${p.paidReference}` : ""}</> : t("waiting")}</li>
        </ol>
        {p.status === "cancelled" ? <p className="text-sm text-muted-foreground">{t("cancelledBecause", { reason: p.cancelledReason ?? "" })}</p> : null}
        <div className="flex flex-wrap items-end gap-2 print:hidden">
          {approve && p.status === "draft" ? (
            iApproved ? <p className="text-sm text-muted-foreground">{t("needsSomeoneElse")}</p> : (
              <AffiliateForm op="payout.approve" back={here} locale={locale}>
                <input type="hidden" name="payoutId" value={p.id} />
                <button type="submit" className={submitBtn}>{p.firstApprovedAt ? t("approveSecond") : t("approveFirst")}</button>
              </AffiliateForm>
            )
          ) : null}
          {approve && p.status === "approved" ? (
            <AffiliateForm op="payout.paid" back={here} locale={locale} className="grid w-full gap-3" label={t("recordTransfer")}>
              <input type="hidden" name="payoutId" value={p.id} />
              <div className={formGrid}>
                <Field label={t("paidMethod")} htmlFor="pp-method">
                  <Select id="pp-method" name="method" defaultValue={p.payoutMethodPref === "cash" ? "cash" : "bank_transfer"}>
                    {(["bank_transfer", "cash", "cheque", "other"] as const).map((x) => <option key={x} value={x}>{t(`paidMethods.${x}`)}</option>)}
                  </Select>
                </Field>
                <TextField id="pp-ref" name="reference" label={t("transferReference")} maxLength={120} />
                <TextField id="pp-on" name="paidOn" type="date" label={t("paidOn")} required defaultValue={businessDateOf(new Date())} />
              </div>
              <p className="text-xs text-muted-foreground">{t("recordTransferHint")}</p>
              <div><button type="submit" className={submitBtn}>{t("recordTransfer")}</button></div>
            </AffiliateForm>
          ) : null}
          {request && (p.status === "draft" || p.status === "approved") ? (
            <MoreActions label={t("cancelPayout")}>
              <AffiliateForm op="payout.cancel" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("cancelPayout")}>
                <input type="hidden" name="payoutId" value={p.id} />
                <TextField id="pc-reason" name="reason" label={t("reason")} required maxLength={500} />
                <button type="submit" className={dangerBtn}>{t("cancelConfirm")}</button>
              </AffiliateForm>
            </MoreActions>
          ) : null}
        </div>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("statement")}</h2>
        <Table>
          <caption className="sr-only">{t("statement")}</caption>
          <THead><TR><TH>{t("earned")}</TH><TH>{t("booking")}</TH><TH>{t("rule")}</TH><TH className="text-end">{t("exVatShort")}</TH><TH className="text-end">{t("commission")}</TH></TR></THead>
          <TBody>
            {live.map((i) => (
              <TR key={i.reference}>
                <TD className="whitespace-nowrap">{fmtDate(i.earnedOn, locale)}</TD>
                <TD><span className="block font-mono text-xs" dir="ltr">{i.reference}</span><span className="block text-xs text-muted-foreground">{locale === "ar" && i.resourceAr ? i.resourceAr : i.resourceEn} · {fmtWhen(i.startsAt, locale)}</span></TD>
                <TD>{i.ruleName}</TD>
                <TD className="text-end tabular-nums">{m(i.baseMinor)}</TD>
                <TD className="text-end tabular-nums">{m(i.amountMinor)}</TD>
              </TR>
            ))}
            <TR><TD colSpan={4} className="text-end font-medium">{t("total")}</TD><TD className="text-end font-semibold tabular-nums">{m(p.totalMinor)}</TD></TR>
          </TBody>
        </Table>
      </Panel>
      <p className="text-xs text-muted-foreground print:hidden">{t("printHint")}</p>
    </div>
  );
}
