import QRCode from "qrcode";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AffiliateForm, fmtDate } from "@/components/affiliates/affiliate-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { affiliateOptions, listBookingReferrals, listReferralCodes } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("referralsTitle") };
}

/** Referral codes (D-058): codes per affiliate (with a QR), and the record of which booking came through which code. */
export default async function ReferralLinksPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const sp = await searchParams;
  const [codes, referrals, affiliates] = await Promise.all([listReferralCodes(actor), listBookingReferrals(actor), affiliateOptions(actor)]);
  const manage = can(actor, "affiliates.manage");
  const record = can(actor, "referrals.record");
  const qrs = await Promise.all(codes.map((c) => QRCode.toDataURL(c.code, { errorCorrectionLevel: "M", margin: 1, width: 320, color: { dark: "#000000", light: "#ffffff" } })));
  const activeAffiliates = affiliates.filter((a) => a.status === "active");
  const m = (minor: string, cur: string) => formatMoney(money(BigInt(minor), isCurrencyCode(cur) ? cur : "AED"), locale);
  const today = businessDateOf(new Date());

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="referral-links">
      <PageHeader title={t("referralsTitle")} subtitle={t("referralsSubtitle")} />
      <BookingNotice sp={sp} />

      {record ? (
        <Panel>
          <AffiliateForm op="referral.record" back="app/affiliates/referrals" locale={locale} className="grid gap-3 p-3" label={t("recordReferral")}>
            <h2 className="font-medium">{t("recordReferral")}</h2>
            <p className="text-xs text-muted-foreground">{t("recordHint")}</p>
            <div className={formGrid}>
              <TextField id="rr-ref" name="reference" label={t("bookingReference")} required placeholder="BK-261201-ABCDE" dir="ltr" maxLength={15} />
              <TextField id="rr-code" name="code" label={t("referralCode")} required placeholder="KARIM10" dir="ltr" maxLength={20} />
              <TextField id="rr-note" name="note" label={t("note")} maxLength={300} className="sm:col-span-2" />
            </div>
            <div><button type="submit" className={submitBtn}>{t("recordButton")}</button></div>
          </AffiliateForm>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("codes")}</h2>
        {codes.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noCodes")}</p> : (
          <Table>
            <caption className="sr-only">{t("codes")}</caption>
            <THead><TR><TH>{t("referralCode")}</TH><TH>{t("affiliate")}</TH><TH>{t("campaign")}</TH><TH className="text-end">{t("uses")}</TH><TH>{t("lastUsed")}</TH><TH>{t("status")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
            <TBody>{codes.map((c, i) => {
              const expired = Boolean(c.expiresOn && c.expiresOn < today);
              const usable = c.active && !expired && c.affiliateStatus === "active";
              return (
                <TR key={c.id} className={usable ? undefined : "opacity-60"}>
                  <TD className="font-mono font-semibold" dir="ltr">{c.code}</TD>
                  <TD>{c.affiliateName}</TD>
                  <TD>{c.campaign ?? "—"}{c.expiresOn ? <span className="block text-xs text-muted-foreground">{t("expiresOn", { date: fmtDate(c.expiresOn, locale) })}</span> : null}</TD>
                  <TD className="text-end tabular-nums">{c.uses}</TD>
                  <TD className="whitespace-nowrap">{c.lastUsed ? fmtWhen(c.lastUsed, locale) : "—"}</TD>
                  <TD><Badge tone={usable ? "success" : "neutral"} dot>{usable ? t("codeActive") : expired ? t("codeExpired") : c.affiliateStatus !== "active" ? t("affiliateNotActive") : t("codeInactive")}</Badge></TD>
                  <TD>
                    <div className="flex flex-wrap gap-1.5">
                      <MoreActions label={t("showQr")}>
                        <figure className="grid w-44 gap-1 rounded-control bg-white p-2 text-center text-black">
                          {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
                          <img src={qrs[i]} alt={t("qrAlt", { code: c.code })} width={160} height={160} className="mx-auto" />
                          <figcaption className="font-mono text-sm font-semibold">{c.code}</figcaption>
                        </figure>
                      </MoreActions>
                      {manage ? (
                        <AffiliateForm op="link.active" back="app/affiliates/referrals" locale={locale}>
                          <input type="hidden" name="linkId" value={c.id} /><input type="hidden" name="active" value={c.active ? "0" : "1"} />
                          <button type="submit" className={smallBtn}>{c.active ? t("deactivate") : t("activate")}</button>
                        </AffiliateForm>
                      ) : null}
                    </div>
                  </TD>
                </TR>
              );
            })}</TBody>
          </Table>
        )}
        {manage ? (
          activeAffiliates.length === 0 ? <p className="border-t p-3 text-sm text-muted-foreground">{t("addAffiliateFirst")}</p> : (
            <AffiliateForm op="link.create" back="app/affiliates/referrals" locale={locale} className="grid gap-3 border-t p-3" label={t("newCode")}>
              <h3 className="text-sm font-medium">{t("newCode")}</h3>
              <div className={formGrid}>
                <Field label={t("affiliate")} htmlFor="nc-aff">
                  <Select id="nc-aff" name="affiliateId">{activeAffiliates.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
                </Field>
                <TextField id="nc-code" name="code" label={t("referralCode")} required placeholder="KARIM10" hint={t("codeHint")} dir="ltr" maxLength={20} />
                <TextField id="nc-camp" name="campaign" label={t("campaign")} maxLength={80} />
                <TextField id="nc-exp" name="expiresOn" type="date" label={t("expires")} hint={t("optional")} />
              </div>
              <div><button type="submit" className={smallBtn}>{t("createCode")}</button></div>
            </AffiliateForm>
          )
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("recentReferrals")}</h2>
        {referrals.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noReferrals")}</p> : (
          <Table>
            <caption className="sr-only">{t("recentReferrals")}</caption>
            <THead><TR><TH>{t("booking")}</TH><TH>{t("affiliate")}</TH><TH>{t("referralCode")}</TH><TH className="text-end">{t("bookingValue")}</TH><TH>{t("bookingStatus")}</TH><TH>{t("recorded")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{referrals.map((r) => (
              <TR key={r.id}>
                <TD><span className="block font-mono text-xs" dir="ltr">{r.reference}</span>
                  <span className="block text-xs text-muted-foreground">{locale === "ar" && r.resourceAr ? r.resourceAr : r.resourceEn} · {fmtWhen(r.startsAt, locale)}</span></TD>
                <TD>{r.affiliateName}</TD>
                <TD className="font-mono" dir="ltr">{r.code}</TD>
                <TD className="text-end tabular-nums">{m(r.priceMinor, r.currency)}</TD>
                <TD>{t.has(`bookingStatuses.${r.status}`) ? t(`bookingStatuses.${r.status}`) : r.status}</TD>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(r.recordedAt, locale)}{r.staffName ? <span className="block text-muted-foreground">{r.staffName}</span> : null}</TD>
                {manage ? (
                  <TD>
                    <MoreActions label={t("remove")}>
                      <AffiliateForm op="referral.remove" back="app/affiliates/referrals" locale={locale} className="flex flex-wrap items-end gap-2" label={t("remove")}>
                        <input type="hidden" name="referralId" value={r.id} />
                        <TextField id={`rm-${r.id.slice(0, 8)}`} name="reason" label={t("reason")} required maxLength={500} />
                        <button type="submit" className={smallBtn}>{t("removeConfirm")}</button>
                      </AffiliateForm>
                    </MoreActions>
                  </TD>
                ) : null}
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("referralsFootnote")}</p>
    </div>
  );
}
