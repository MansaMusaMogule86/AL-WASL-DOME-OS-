import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { fmtWhen } from "@/components/engagement/engagement-ui";
import { FinanceForm } from "@/components/finance/finance-ui";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { dailyReconciliation, listCashSessions, sessionExpected } from "@/modules/finance/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("finance"))("recTitle") };
}

/** Reconciliation (D-060): cash drawer with a blind count, variance approval, and a day-by-day money-in / money-out check. */
export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "invoices.read");
  const t = await getTranslations("finance");
  const sp = await searchParams;
  const cash = can(actor, "cash.manage");
  const supervisor = can(actor, "invoices.issue");
  const [sessions, days] = await Promise.all([listCashSessions(actor), dailyReconciliation(actor)]);
  const open = sessions.find((s) => s.status === "open");
  const live = open && supervisor ? await sessionExpected(actor, open.id) : null;
  const fmt = (minor: string | bigint) => formatMoney(money(BigInt(minor), "AED"), locale);
  const signed = (minor: string) => (minor.startsWith("-") ? `−${fmt(minor.slice(1))}` : minor === "0" ? fmt(0n) : `+${fmt(minor)}`);
  const today = days[0];
  const tone = { open: "info", pending_approval: "warning", closed: "success" } as const;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="reconciliation">
      <PageHeader title={t("recTitle")} subtitle={t("recSubtitle")} />
      <BookingNotice sp={sp} />
      {today ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <StatTile label={t("recCashToday")}>{fmt(today.cashMinor)}</StatTile>
          <StatTile label={t("recCardToday")}>{fmt(today.cardMinor)}</StatTile>
          <StatTile label={t("recOtherToday")}>{fmt(today.otherMinor)}</StatTile>
          <StatTile label={t("recRefundsToday")}>{fmt(today.refundsMinor)}</StatTile>
        </div>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("drawerTitle")}</h2>
        {open ? (
          <div className="grid gap-3 p-3">
            <p className="text-sm"><Badge tone="info" dot>{t("drawerOpen")}</Badge> {open.register} · {t("drawerOpenedBy", { who: open.openedBy ?? "—", when: fmtWhen(open.openedAt, locale) })} · {t("float")}: {fmt(open.floatMinor)}</p>
            {live ? (
              <p className="rounded-control bg-muted/40 p-2 text-sm">{t("drawerLive", { receipts: fmt(live.receiptsMinor), refunds: fmt(live.refundsMinor), expenses: fmt(live.expensesMinor), expected: fmt(live.expectedMinor) })}
                <span className="block text-xs text-muted-foreground">{t("drawerLiveHint")}</span></p>
            ) : <p className="text-xs text-muted-foreground">{t("blindHint")}</p>}
            {cash ? (
              <FinanceForm op="cash.close" back="app/finance/reconciliation" locale={locale} className="grid gap-3" label={t("drawerClose")}>
                <input type="hidden" name="sessionId" value={open.id} />
                <div className={formGrid}>
                  <TextField id="dc-c" name="counted" label={t("counted")} required inputMode="decimal" hint={t("countedHint")} />
                  <TextField id="dc-n" name="note" label={t("note")} maxLength={500} hint={t("closeNoteHint")} />
                </div>
                <div><button type="submit" className={submitBtn}>{t("drawerClose")}</button></div>
              </FinanceForm>
            ) : null}
          </div>
        ) : cash ? (
          <FinanceForm op="cash.open" back="app/finance/reconciliation" locale={locale} className="grid gap-3 p-3" label={t("drawerOpenAction")}>
            <p className="text-sm text-muted-foreground">{t("drawerClosedNow")}</p>
            <div className={formGrid}>
              <TextField id="do-r" name="register" label={t("register")} maxLength={60} defaultValue="Main desk" />
              <TextField id="do-f" name="float" label={t("floatAed")} required inputMode="decimal" defaultValue="500.00" />
            </div>
            <div><button type="submit" className={submitBtn}>{t("drawerOpenAction")}</button></div>
          </FinanceForm>
        ) : <p className="p-3 text-sm text-muted-foreground">{t("drawerClosedNow")}</p>}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("sessions")}</h2>
        {sessions.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noSessions")}</p> : (
          <Table>
            <caption className="sr-only">{t("sessions")}</caption>
            <THead><TR><TH>{t("register")}</TH><TH>{t("opened")}</TH><TH>{t("closed")}</TH><TH className="text-end">{t("expected")}</TH><TH className="text-end">{t("counted")}</TH><TH className="text-end">{t("variance")}</TH><TH>{t("status")}</TH></TR></THead>
            <TBody>{sessions.map((s) => (
              <TR key={s.id}>
                <TD>{s.register}<span className="block text-xs text-muted-foreground">{t("float")}: {fmt(s.floatMinor)}</span></TD>
                <TD className="whitespace-nowrap text-xs">{fmtWhen(s.openedAt, locale)}<span className="block text-muted-foreground">{s.openedBy}</span></TD>
                <TD className="whitespace-nowrap text-xs">{s.closedAt ? fmtWhen(s.closedAt, locale) : "—"}<span className="block text-muted-foreground">{s.closedBy}</span></TD>
                <TD className="text-end tabular-nums">{s.expectedMinor ? fmt(s.expectedMinor) : "—"}</TD>
                <TD className="text-end tabular-nums">{s.countedMinor ? fmt(s.countedMinor) : "—"}</TD>
                <TD className={`text-end tabular-nums ${s.varianceMinor && s.varianceMinor !== "0" ? "font-semibold text-danger" : ""}`}>{s.varianceMinor ? signed(s.varianceMinor) : "—"}</TD>
                <TD><Badge tone={tone[s.status as keyof typeof tone] ?? "neutral"} dot>{t(`sessionStatus.${s.status}`)}</Badge>
                  {s.closeNote ? <span className="block text-xs text-muted-foreground">{s.closeNote}</span> : null}
                  {s.approvalNote ? <span className="block text-xs text-muted-foreground">{t("approvedBy", { who: s.approvedBy ?? "—" })}: {s.approvalNote}</span> : null}
                  {s.status === "pending_approval" && supervisor && s.closedById !== actor.userId ? (
                    <FinanceForm op="cash.approve" back="app/finance/reconciliation" locale={locale} className="mt-2 flex flex-wrap items-end gap-2" label={t("approveVariance")}>
                      <input type="hidden" name="sessionId" value={s.id} />
                      <TextField id={`ca-${s.id.slice(0, 8)}`} name="note" label={t("note")} required maxLength={500} />
                      <button type="submit" className={smallBtn}>{t("approveVariance")}</button>
                    </FinanceForm>) : null}</TD>
              </TR>))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-medium">{t("daily")}</h2>
        <Table>
          <caption className="sr-only">{t("daily")}</caption>
          <THead><TR><TH>{t("day")}</TH><TH className="text-end">{t("cash")}</TH><TH className="text-end">{t("card")}</TH><TH className="text-end">{t("otherMethods")}</TH><TH className="text-end">{t("kindBooking")}</TH><TH className="text-end">POS</TH><TH className="text-end">{t("academy")}</TH><TH className="text-end">{t("refTitle")}</TH><TH className="text-end">{t("netCash")}</TH></TR></THead>
          <TBody>{days.map((d) => (
            <TR key={d.day} className={d.receipts === 0 ? "text-muted-foreground" : undefined}>
              <TD className="whitespace-nowrap text-xs">{d.day}<span className="block">{t("receiptsN", { n: d.receipts })}</span></TD>
              <TD className="text-end tabular-nums">{fmt(d.cashMinor)}</TD>
              <TD className="text-end tabular-nums">{fmt(d.cardMinor)}</TD>
              <TD className="text-end tabular-nums">{fmt(d.otherMinor)}</TD>
              <TD className="text-end tabular-nums">{fmt(d.bookingsMinor)}</TD>
              <TD className="text-end tabular-nums">{fmt(d.posMinor)}</TD>
              <TD className="text-end tabular-nums">{fmt(d.academiesMinor)}</TD>
              <TD className="text-end tabular-nums">{d.refundsMinor !== "0" ? `−${fmt(d.refundsMinor)}` : fmt(0n)}</TD>
              <TD className="text-end font-semibold tabular-nums">{fmt(BigInt(d.cashMinor) - BigInt(d.cashRefundsMinor) - BigInt(d.drawerExpensesMinor))}</TD>
            </TR>))}
          </TBody>
        </Table>
        <p className="border-t p-3 text-xs text-muted-foreground">{t("dailyHint")}</p>
      </Panel>

      {supervisor ? (
        <Panel>
          <FinanceForm op="cash.variance" back="app/finance/reconciliation" locale={locale} className="flex flex-wrap items-end gap-2 p-3" label={t("varianceLimit")}>
            <TextField id="cv-l" name="limit" label={t("varianceLimit")} hint={t("varianceLimitHint")} inputMode="decimal" defaultValue="20.00" />
            <button type="submit" className={smallBtn}>{t("save")}</button>
          </FinanceForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("recFootnote")}</p>
    </div>
  );
}
