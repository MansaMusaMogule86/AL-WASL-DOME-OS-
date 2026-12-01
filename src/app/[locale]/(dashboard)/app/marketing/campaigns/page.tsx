import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { MarketingForm, textarea } from "@/components/marketing/marketing-ui";
import { formGrid, smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { listCampaigns, listCoupons, SEGMENTS, segmentSizes } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("campTitle") };
}

/** Campaigns (D-059): one message to a consenting audience segment, sent from staff's own WhatsApp / Gmail and logged. */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const sp = await searchParams;
  const manage = can(actor, "marketing.manage");
  const [campaigns, wa, em, coupons] = await Promise.all([listCampaigns(actor), segmentSizes(actor, "whatsapp"), segmentSizes(actor, "email"),
    manage ? listCoupons(actor) : Promise.resolve([])]);
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const tone = { active: "success", completed: "info", cancelled: "neutral" } as const;
  const total = (k: "messaged" | "booked") => campaigns.reduce((a, c) => a + c[k], 0);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="campaigns">
      <PageHeader title={t("campTitle")} subtitle={t("campSubtitle")} />
      <BookingNotice sp={sp} />
      <p className="rounded-card border border-dashed p-3 text-sm text-muted-foreground">{t("campNotConnected")}</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("campActive")}>{campaigns.filter((c) => c.status === "active").length}</StatTile>
        <StatTile label={t("campMessaged")}>{total("messaged")}</StatTile>
        <StatTile label={t("campBooked")}>{total("booked")}</StatTile>
        <StatTile label={t("campValue")}>{m(campaigns.reduce((a, c) => a + BigInt(c.bookingsMinor), 0n))}</StatTile>
      </div>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("campAudiences")}</h2>
        <Table>
          <caption className="sr-only">{t("campAudiences")}</caption>
          <THead><TR><TH>{t("campSegment")}</TH><TH className="text-end">WhatsApp</TH><TH className="text-end">{t("campEmail")}</TH></TR></THead>
          <TBody>{SEGMENTS.map((s) => (
            <TR key={s}><TD>{t(`seg.${s}`)}<span className="block text-xs text-muted-foreground">{t(`segHint.${s}`)}</span></TD>
              <TD className="text-end tabular-nums">{wa[s] ?? 0}</TD><TD className="text-end tabular-nums">{em[s] ?? 0}</TD></TR>))}
          </TBody>
        </Table>
        <p className="border-t p-3 text-xs text-muted-foreground">{t("campConsentNote")}</p>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("campList")}</h2>
        {campaigns.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("campNone")}</p> : (
          <Table>
            <caption className="sr-only">{t("campList")}</caption>
            <THead><TR><TH>{t("name")}</TH><TH>{t("campAudience")}</TH><TH className="text-end">{t("campMessagedShort")}</TH><TH className="text-end">{t("campBookedShort")}</TH><TH className="text-end">{t("campValueShort")}</TH><TH className="text-end">{t("campCouponUses")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{campaigns.map((c) => (
              <TR key={c.id}>
                <TD><Link className="font-medium underline-offset-2 hover:underline" href={`/${locale}/app/marketing/campaigns/${c.id}`}>{c.name}</Link>
                  <span className="block text-xs text-muted-foreground">{fmtWhen(c.createdAt, locale)}{c.createdBy ? ` · ${c.createdBy}` : ""}</span></TD>
                <TD className="text-xs">{c.channel === "whatsapp" ? "WhatsApp" : t("campEmail")} · {t(`seg.${c.segment}`)}{c.couponCode ? <span className="block font-mono" dir="ltr">{c.couponCode}</span> : null}</TD>
                <TD className="text-end tabular-nums">{c.messaged}</TD>
                <TD className="text-end tabular-nums">{c.booked}{c.messaged ? <span className="block text-xs text-muted-foreground">{Math.round((c.booked * 100) / c.messaged)}%</span> : null}</TD>
                <TD className="text-end tabular-nums">{m(c.bookingsMinor)}</TD>
                <TD className="text-end tabular-nums">{c.couponCode ? c.couponUses : "—"}</TD>
                <TD><Badge tone={tone[c.status as keyof typeof tone] ?? "neutral"} dot>{t(`campStates.${c.status}`)}</Badge></TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      {manage ? (
        <Panel>
          <MarketingForm op="campaign.create" back="app/marketing/campaigns" locale={locale} className="grid gap-3 p-3" label={t("campNew")}>
            <h2 className="font-medium">{t("campNew")}</h2>
            <div className={formGrid}>
              <TextField id="nk-name" name="name" label={t("name")} required maxLength={120} placeholder={t("campNamePh")} />
              <Field label={t("campChannel")} htmlFor="nk-ch">
                <Select id="nk-ch" name="channel" defaultValue="whatsapp"><option value="whatsapp">WhatsApp</option><option value="email">{t("campEmail")}</option></Select>
              </Field>
              <Field label={t("campAudience")} htmlFor="nk-seg">
                <Select id="nk-seg" name="segment" defaultValue="lapsed">{SEGMENTS.map((s) => (
                  <option key={s} value={s}>{t("segOption", { name: t(`seg.${s}`), wa: wa[s] ?? 0, email: em[s] ?? 0 })}</option>))}
                </Select>
              </Field>
              <Field label={t("campCoupon")} htmlFor="nk-cp">
                <Select id="nk-cp" name="couponId" defaultValue=""><option value="">{t("campNoCoupon")}</option>
                  {coupons.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</Select>
              </Field>
              <TextField id="nk-subj" name="subject" label={t("subject")} hint={t("campSubjectHint")} maxLength={200} />
            </div>
            <Field label={t("message")} htmlFor="nk-body" hint={t("campPlaceholders")}>
              <textarea id="nk-body" name="body" required maxLength={2000} className={textarea} defaultValue={t("campBodyDefault")} />
            </Field>
            <div><button type="submit" className={smallBtn}>{t("campCreate")}</button></div>
          </MarketingForm>
        </Panel>
      ) : null}
    </div>
  );
}
