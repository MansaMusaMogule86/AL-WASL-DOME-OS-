import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { SportsForm, submitBtn, TextField, timeOf, WhenCell } from "@/components/sports/sports-ui";
import { TicketScanner } from "@/components/sports/ticket-scanner";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { ticketingOverview } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.ticketing"))("title") };
}

/** Door desk: check a ticket code in, and see issued / checked-in counts for live ticketed events. */
export default async function TicketingPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const sp = await searchParams;
  const { events, recent } = await ticketingOverview(actor);
  const manage = can(actor, "sports.manage");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-ticketing">
      <PageHeader title={t("ticketing.title")} subtitle={t("ticketing.subtitle")} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("ticketing.checkIn")}</h2>
          <SportsForm op="ticket.checkin" back="app/ticketing" locale={locale} className="flex flex-wrap items-end gap-3">
            <TextField id="tk-code" name="code" label={t("fields.code")} required placeholder="TK-XXXXXXXX" dir="ltr" maxLength={11} className="w-56" />
            <button type="submit" className={submitBtn}>{t("ticketing.checkInBtn")}</button>
            <TicketScanner inputId="tk-code" />
          </SportsForm>
          <p className="mt-2 text-xs text-muted-foreground">{t("ticketing.hint")}</p>
        </Panel>
      ) : null}
      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("ticketing.live")}</h2>
        {events.length === 0 ? <div className="p-4"><EmptyState title={t("ticketing.noEvents")} /></div> : (
          <Table>
            <caption className="sr-only">{t("ticketing.live")}</caption>
            <THead><TR><TH>{t("fields.title")}</TH><TH>{t("fields.when")}</TH><TH>{t("fields.issued")}</TH><TH>{t("ticketing.inside")}</TH><TH>{t("ticketing.unpaid")}</TH></TR></THead>
            <TBody>
              {events.map((e) => (
                <TR key={e.id}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/events/${e.id}`}>{e.title}</Link></TD>
                  <TD><WhenCell start={e.start} end={e.end} locale={locale} /></TD>
                  <TD className="tabular-nums">{e.issued}{e.capacity ? `/${e.capacity}` : ""}</TD>
                  <TD className="tabular-nums">{e.checkedIn}</TD>
                  <TD className="tabular-nums">{e.unpaid}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("ticketing.unpaidNote")}</p>
      </Panel>
      {recent.length ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("ticketing.recent")}</h2>
          <ul className="divide-y text-sm">
            {recent.map((r) => (
              <li key={r.code} className="flex flex-wrap gap-2 p-3">
                <span className="font-mono text-xs" dir="ltr">{r.code}</span><span className="font-medium">{r.holder}</span>
                <span className="text-muted-foreground">{r.event}</span><span className="ms-auto tabular-nums" dir="ltr">{timeOf(r.at, locale)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
