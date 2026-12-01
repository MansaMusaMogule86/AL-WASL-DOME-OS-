import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { RequestForm } from "@/components/services/request-form";
import { RequestList } from "@/components/services/request-list";
import { formGrid, smallBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { listServiceRequests, requestCatalogue, requestStats, requestTargets } from "@/modules/services/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("services"))("title") };
}

/** Service requests (D-061): everything guests, customers and organizers asked for — drinks, speakers, DJ, decorations — in one queue. */
export default async function ServiceRequestsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("services");
  const sp = await searchParams;
  const v = one(sp.view);
  const view = v === "upcoming" || v === "all" ? v : "open";
  const record = can(actor, "bookings.create") || can(actor, "sports.manage");
  const decide = can(actor, "bookings.modify") || can(actor, "sports.manage");
  const manage = can(actor, "inventory.manage");
  const [stats, rows, catalogue, targets] = await Promise.all([requestStats(actor), listServiceRequests(actor, { view }),
    requestCatalogue(actor, manage), record ? requestTargets(actor) : Promise.resolve([])]);
  const active = catalogue.filter((c) => c.active);
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const chip = (on: boolean) => `rounded-full border px-3 py-1 ${on ? "border-primary bg-primary/10" : "text-muted-foreground"}`;
  const back = `app/requests${view === "open" ? "" : `?view=${view}`}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="service-requests">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <BookingNotice sp={sp} />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatTile label={t("toConfirm")} tone={stats.toConfirm ? "danger" : undefined}>{stats.toConfirm}</StatTile>
        <StatTile label={t("toDeliver")}>{stats.toDeliver}</StatTile>
        <StatTile label={t("today")}>{stats.today}</StatTile>
        <StatTile label={t("toCharge")}>{stats.toCharge}</StatTile>
      </div>

      {record ? (
        <Panel>
          <RequestForm locale={locale} back={back} catalogue={active}
            targets={targets.map((x) => ({ value: `${x.kind}:${x.id}`, label: `${t(`kind.${x.kind}`)} · ${x.title} · ${fmtWhen(x.start, locale)}` }))} />
        </Panel>
      ) : null}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="font-medium">{t("queue")}</h2>
          <nav className="flex flex-wrap gap-1 text-sm" aria-label={t("queue")}>
            {(["open", "upcoming", "all"] as const).map((x) => (
              <Link key={x} href={`/${locale}/app/requests${x === "open" ? "" : `?view=${x}`}`} className={chip(view === x)} aria-current={view === x ? "page" : undefined}>{t(`view.${x}`)}</Link>))}
          </nav>
        </div>
        <RequestList rows={rows} locale={locale} back={back} canDecide={decide} canCharge={can(actor, "pos.sell")} />
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("catalogue")}</h2>
        {catalogue.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noCatalogue")}</p> : (
          <Table>
            <caption className="sr-only">{t("catalogue")}</caption>
            <THead><TR><TH>{t("item")}</TH><TH>{t("category")}</TH><TH className="text-end">{t("price")}</TH><TH className="text-end">{t("notice")}</TH><TH className="text-end">{t("requests30")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
            <TBody>{catalogue.map((c) => (
              <TR key={c.id} className={c.active ? undefined : "opacity-60"}>
                <TD>{locale === "ar" && c.nameAr ? c.nameAr : c.nameEn}{c.description ? <span className="block text-xs text-muted-foreground">{c.description}</span> : null}</TD>
                <TD className="text-xs">{c.category ?? "—"}<span className="block text-muted-foreground">{t(`itemKind.${c.kind}`)}</span></TD>
                <TD className="text-end tabular-nums">{c.priceOnRequest ? <Badge tone="neutral">{t("onRequest")}</Badge> : fmt(c.priceMinor)}</TD>
                <TD className="text-end tabular-nums text-xs">{c.leadTimeHours ? t("noticeH", { h: c.leadTimeHours }) : "—"}</TD>
                <TD className="text-end tabular-nums">{c.requests30}</TD>
                {manage ? <TD><FinanceForm op="svc.itemActive" back="app/requests" locale={locale}><input type="hidden" name="productId" value={c.id} />
                  <input type="hidden" name="active" value={c.active ? "0" : "1"} /><button type="submit" className={smallBtn}>{c.active ? t("hide") : t("show")}</button></FinanceForm></TD> : null}
              </TR>))}
            </TBody>
          </Table>
        )}
        {manage ? (
          <FinanceForm op="svc.item" back="app/requests" locale={locale} className="grid gap-3 border-t p-3" label={t("newItem")}>
            <h3 className="text-sm font-medium">{t("newItem")}</h3>
            <div className={formGrid}>
              <TextField id="si-en" name="nameEn" label={t("nameEn")} required maxLength={120} placeholder={t("namePh")} />
              <TextField id="si-ar" name="nameAr" label={t("nameAr")} maxLength={120} dir="rtl" />
              <Field label={t("type")} htmlFor="si-k">
                <Select id="si-k" name="kind" defaultValue="service"><option value="service">{t("itemKind.service")}</option><option value="addon">{t("itemKind.addon")}</option><option value="good">{t("itemKind.good")}</option></Select>
              </Field>
              <TextField id="si-c" name="category" label={t("category")} maxLength={60} placeholder={t("categoryPh")} />
              <TextField id="si-p" name="price" label={t("priceAed")} inputMode="decimal" hint={t("priceHint")} />
              <TextField id="si-l" name="leadTime" type="number" min={0} max={720} label={t("noticeLabel")} hint={t("noticeHint")} />
              <TextField id="si-d" name="description" label={t("description")} maxLength={500} />
              <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="onRequest" /> {t("onRequestLabel")}</label>
            </div>
            <div><button type="submit" className={smallBtn}>{t("createItem")}</button></div>
          </FinanceForm>
        ) : null}
      </Panel>
      <p className="text-xs text-muted-foreground">{t("footnote")}</p>
    </div>
  );
}
