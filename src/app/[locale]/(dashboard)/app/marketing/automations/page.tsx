import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen, linkBtn, whatsappHref } from "@/components/engagement/engagement-ui";
import { MarketingForm, textarea } from "@/components/marketing/marketing-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { smallBtn } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { automationMessage, automationOverview, automationQueue, listCoupons, type AutomationKind } from "@/modules/marketing/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("marketing"))("autoTitle") };
}

/** Automations (D-059): rules that make WhatsApp messages come due; staff log + open each one (no provider connected). */
export default async function AutomationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "marketing.read");
  const t = await getTranslations("marketing");
  const sp = await searchParams;
  const manage = can(actor, "marketing.manage");
  const worker = manage || can(actor, "communications.manage");
  const loggedId = one(sp.logged);
  const [rules, queue, coupons, logged] = await Promise.all([
    automationOverview(actor), worker ? automationQueue(actor) : Promise.resolve([]), manage ? listCoupons(actor) : Promise.resolve([]),
    worker && /^[0-9a-f-]{36}$/.test(loggedId) ? automationMessage(actor, loggedId) : Promise.resolve(null),
  ]);
  const due = rules.reduce((a, r) => a + r.due, 0);
  const service: AutomationKind[] = ["booking_reminder", "membership_expiring"];

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="automations">
      <PageHeader title={t("autoTitle")} subtitle={t("autoSubtitle")} />
      <BookingNotice sp={sp} />
      {logged ? (
        <div className="rounded-card border border-success/40 bg-success/10 p-3 text-sm" role="status">
          <span className="me-2">{t("openNow")}</span>
          <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={whatsappHref(logged.phone, logged.body)}>{t("openWhatsapp")}</a>
        </div>
      ) : null}
      <p className="rounded-card border border-dashed p-3 text-sm text-muted-foreground">{t("autoNotConnected")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("autoDue")}>{due}</StatTile>
        <StatTile label={t("autoSent30")}>{rules.reduce((a, r) => a + r.sent30, 0)}</StatTile>
        <StatTile label={t("autoOn")}>{rules.filter((r) => r.enabled).length} / {rules.length}</StatTile>
      </div>

      {worker ? (
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("autoQueue", { n: queue.length })}</h2>
          {queue.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("autoQueueEmpty")}</p> : (
            <Table>
              <caption className="sr-only">{t("autoQueue", { n: queue.length })}</caption>
              <THead><TR><TH>{t("autoRule")}</TH><TH>{t("customer")}</TH><TH>{t("message")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
              <TBody>{queue.map((q) => (
                <TR key={q.key}>
                  <TD className="text-xs"><Badge tone={service.includes(q.kind) ? "info" : "neutral"}>{t(`autoKind.${q.kind}`)}</Badge>
                    {q.context ? <span className="mt-1 block text-muted-foreground" dir="ltr">{q.context}</span> : null}</TD>
                  <TD>{q.name ?? "—"}<span className="block text-xs text-muted-foreground" dir="ltr">{q.phone}</span></TD>
                  <TD className="max-w-md text-xs">{q.body}</TD>
                  <TD><div className="flex flex-wrap gap-2">
                    <MarketingForm op="auto.send" back="app/marketing/automations" locale={locale}>
                      <input type="hidden" name="key" value={q.key} /><button type="submit" className={smallBtn}>{t("logAndOpenWa")}</button>
                    </MarketingForm>
                    <MarketingForm op="auto.skip" back="app/marketing/automations" locale={locale}>
                      <input type="hidden" name="key" value={q.key} /><button type="submit" className={smallBtn}>{t("autoSkip")}</button>
                    </MarketingForm>
                  </div></TD>
                </TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("autoRules")}</h2>
        <ul className="divide-y">{rules.map((r) => (
          <li key={r.kind} className="grid gap-2 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-medium">{t(`autoKind.${r.kind}`)} <Badge tone={r.enabled ? "success" : "neutral"} dot>{r.enabled ? t("autoEnabled") : r.saved ? t("autoDisabled") : t("autoNotSet")}</Badge>
                  {service.includes(r.kind) ? <> <Badge tone="info">{t("autoService")}</Badge></> : <> <Badge tone="neutral">{t("autoConsent")}</Badge></>}</h3>
                <p className="text-xs text-muted-foreground">{t(`autoWhen.${r.kind}`)}</p>
                {r.body ? <p className="mt-1 text-sm">{r.body}</p> : null}
                {r.couponCode ? <p className="text-xs text-muted-foreground">{t("campWithCoupon")} <span className="font-mono" dir="ltr">{r.couponCode}</span></p> : null}
              </div>
              <div className="grid grid-cols-3 gap-4 text-end text-sm">
                <div><span className="block text-xs text-muted-foreground">{t("autoDueShort")}</span><span className="tabular-nums">{r.due}</span></div>
                <div><span className="block text-xs text-muted-foreground">{t("autoSentShort")}</span><span className="tabular-nums">{r.sent30}</span></div>
                <div><span className="block text-xs text-muted-foreground">{t("autoSkippedShort")}</span><span className="tabular-nums">{r.skipped30}</span></div>
              </div>
            </div>
            {r.updatedAt ? <p className="text-xs text-muted-foreground">{t("autoUpdated", { when: fmtWhen(r.updatedAt, locale), who: r.updatedBy ?? "—" })}</p> : null}
            {manage ? (
              <MoreActions label={r.saved ? t("autoEdit") : t("autoSetUp")}>
                <MarketingForm op="auto.save" back="app/marketing/automations" locale={locale} className="grid gap-2" label={t(`autoKind.${r.kind}`)}>
                  <input type="hidden" name="kind" value={r.kind} />
                  <Field label={t("message")} htmlFor={`ab-${r.kind}`} hint={t("autoPlaceholders")}>
                    <textarea id={`ab-${r.kind}`} name="body" required maxLength={1000} className={textarea} defaultValue={r.body ?? t(`autoDefault.${r.kind}`)} />
                  </Field>
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label={t("status")} htmlFor={`ae-${r.kind}`}>
                      <Select id={`ae-${r.kind}`} name="enabled" defaultValue={r.saved && !r.enabled ? "0" : "1"}><option value="1">{t("autoEnabled")}</option><option value="0">{t("autoDisabled")}</option></Select>
                    </Field>
                    <Field label={t("campCoupon")} htmlFor={`ac-${r.kind}`}>
                      <Select id={`ac-${r.kind}`} name="couponId" defaultValue={r.couponId ?? ""}><option value="">{t("campNoCoupon")}</option>
                        {coupons.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</Select>
                    </Field>
                    <button type="submit" className={smallBtn}>{t("autoSave")}</button>
                  </div>
                </MarketingForm>
              </MoreActions>
            ) : null}
          </li>))}
        </ul>
      </Panel>
      <p className="text-xs text-muted-foreground">{t("autoFootnote")}</p>
    </div>
  );
}
