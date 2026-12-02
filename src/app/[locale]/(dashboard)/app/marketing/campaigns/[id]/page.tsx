import Link from "next/link";
import { SendButton } from "@/components/messaging/send-button";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen, gmailComposeHref, linkBtn, mailtoHref, whatsappHref } from "@/components/engagement/engagement-ui";
import { MarketingForm } from "@/components/marketing/marketing-ui";
import { smallBtn } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { campaignRecipients, listCampaigns } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("campTitle") };
}

/** One campaign: the message, its results and the recipient list staff work through (log + open in own WhatsApp / Gmail). */
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const [c] = await listCampaigns(actor, id);
  if (!c) notFound();
  const manage = can(actor, "marketing.manage");
  const recipients = manage ? await campaignRecipients(actor, id) : [];
  const m = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const loggedId = one(sp.logged);
  const logged = loggedId ? recipients.find((r) => r.messageId === loggedId) : undefined;
  const addr = (r: (typeof recipients)[number]) => (c.channel === "whatsapp" ? r.phone : r.email);
  const openHref = (r: (typeof recipients)[number]) =>
    c.channel === "whatsapp" ? whatsappHref(r.phone!, r.body ?? "") : gmailComposeHref(r.email!, c.subject, r.body ?? "");
  const pending = recipients.filter((r) => !r.messageId);
  const tone = { active: "success", completed: "info", cancelled: "neutral" } as const;
  const back = `app/marketing/campaigns/${c.id}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="campaign">
      <PageHeader title={c.name} subtitle={`${c.channel === "whatsapp" ? "WhatsApp" : t("campEmail")} · ${t(`seg.${c.segment}`)}`} />
      <p className="text-sm"><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/marketing/campaigns`}>← {t("campTitle")}</Link>
        {" "}<Badge tone={tone[c.status as keyof typeof tone] ?? "neutral"} dot>{t(`campStates.${c.status}`)}</Badge></p>
      <BookingNotice sp={sp} />
      {logged && addr(logged) ? (
        <div className="rounded-card border border-success/40 bg-success/10 p-3 text-sm" role="status">
          <span className="me-2">{t("openNow")}</span>
          <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={openHref(logged)}>{c.channel === "whatsapp" ? t("openWhatsapp") : t("openGmail")}</a>
          {c.channel === "email" ? <a className={`${linkBtn} ms-2`} href={mailtoHref(logged.email!, c.subject, logged.body ?? "")}>{t("otherMailApp")}</a> : null}
          <SendButton actor={actor} locale={locale} communicationId={logged.messageId!} channel={c.channel} back={`${back}?logged=${logged.messageId}`} sendError={one(sp.sendError)} />
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("campMessaged")}>{c.messaged}{manage ? <span className="text-sm font-normal text-muted-foreground"> / {recipients.length}</span> : null}</StatTile>
        <StatTile label={t("campBooked")}>{c.booked}</StatTile>
        <StatTile label={t("campValue")}>{m(c.bookingsMinor)}</StatTile>
        <StatTile label={t("campCouponUses")}>{c.couponCode ? c.couponUses : "—"}</StatTile>
      </div>
      <Panel>
        <div className="grid gap-1 p-3">
          <h2 className="font-medium">{t("message")}</h2>
          {c.subject ? <p className="text-sm font-medium">{c.subject}</p> : null}
          <p className="whitespace-pre-wrap text-sm">{c.body}</p>
          {c.couponCode ? <p className="text-xs text-muted-foreground">{t("campWithCoupon")} <span className="font-mono" dir="ltr">{c.couponCode}</span></p> : null}
        </div>
      </Panel>

      {manage ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h2 className="font-medium">{t("campRecipients", { left: pending.length, total: recipients.length })}</h2>
            {c.status === "active" ? (
              <div className="flex gap-2">
                <MarketingForm op="campaign.close" back={back} locale={locale}><input type="hidden" name="campaignId" value={c.id} />
                  <input type="hidden" name="status" value="completed" /><button type="submit" className={smallBtn}>{t("campComplete")}</button></MarketingForm>
                <MarketingForm op="campaign.close" back={back} locale={locale}><input type="hidden" name="campaignId" value={c.id} />
                  <input type="hidden" name="status" value="cancelled" /><button type="submit" className={smallBtn}>{t("campCancel")}</button></MarketingForm>
              </div>
            ) : null}
          </div>
          {recipients.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("campNoRecipients")}</p> : (
            <Table>
              <caption className="sr-only">{t("campRecipients", { left: pending.length, total: recipients.length })}</caption>
              <THead><TR><TH>{t("customer")}</TH><TH>{t("recipient")}</TH><TH>{t("status")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
              <TBody>{recipients.map((r) => (
                <TR key={r.customerId}>
                  <TD>{r.name}</TD>
                  <TD className="text-xs" dir="ltr">{addr(r)}</TD>
                  <TD className="text-xs">{r.messagedAt ? <>{t("campSentAt", { when: fmtWhen(r.messagedAt, locale) })}{r.bookedAfter ? <> <Badge tone="success">{t("campBookedBadge")}</Badge></> : null}</> : t("campNotYet")}</TD>
                  <TD>{r.messageId ? (
                    <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={openHref(r)}>{t("campOpenAgain")}</a>
                  ) : c.status === "active" ? (
                    <MarketingForm op="campaign.send" back={back} locale={locale}>
                      <input type="hidden" name="campaignId" value={c.id} /><input type="hidden" name="customerId" value={r.customerId} />
                      <button type="submit" className={smallBtn}>{c.channel === "whatsapp" ? t("logAndOpenWa") : t("logAndOpenGmail")}</button>
                    </MarketingForm>
                  ) : null}</TD>
                </TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
      ) : <p className="text-xs text-muted-foreground">{t("campReadOnly")}</p>}
    </div>
  );
}
