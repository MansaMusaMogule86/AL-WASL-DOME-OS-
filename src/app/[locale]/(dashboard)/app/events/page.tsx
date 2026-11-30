import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, formGrid, SportsForm, SportsStatus, submitBtn, Tabs, TextField, WhenCell } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { listEvents } from "@/modules/sports/server/queries";

const EVENT_KINDS = ["community", "corporate", "tournament_day", "screening", "camp_day", "other"] as const;

export async function generateMetadata() {
  return { title: (await getTranslations("sports.events"))("title") };
}

export default async function EventsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const sp = await searchParams;
  const when = one(sp.when) === "past" ? "past" : "upcoming";
  const events = await listEvents(actor, when);
  const manage = can(actor, "sports.manage");
  const today = businessDateOf(new Date());

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-events">
      <PageHeader title={t("events.title")} subtitle={t("events.subtitle")} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("events.new")}</h2>
          <SportsForm op="event.create" back="app/events" locale={locale} className="grid gap-3">
            <div className={formGrid}>
              <TextField id="e-title" name="title" label={t("fields.title")} required maxLength={120} />
              <EnumSelect id="e-kind" name="kind" label={t("fields.kind")} values={EVENT_KINDS} ns="sports.eventKind" />
              <TextField id="e-date" name="date" type="date" label={t("fields.date")} required defaultValue={today} />
              <TextField id="e-start" name="startTime" type="time" step={1800} label={t("fields.start")} required defaultValue="18:00" />
              <TextField id="e-edate" name="endDate" type="date" label={t("fields.endDate")} hint={t("events.sameDay")} />
              <TextField id="e-end" name="endTime" type="time" step={1800} label={t("fields.end")} required defaultValue="21:00" />
              <TextField id="e-cap" name="capacity" type="number" min={1} max={10000} label={t("fields.capacity")} />
              <Field label={t("fields.ticketed")} htmlFor="e-tick"><span className="flex h-9 items-center"><input id="e-tick" name="ticketed" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
              <TextField id="e-org" name="organizerName" label={t("fields.organizer")} maxLength={120} />
              <TextField id="e-orgp" name="organizerPhone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
              <TextField id="e-desc" name="description" label={t("fields.description")} className="sm:col-span-2" maxLength={4000} />
            </div>
            <div><button type="submit" className={submitBtn}>{t("events.create")}</button></div>
          </SportsForm>
        </Panel>
      ) : null}
      <Panel>
        <div className="border-b p-3">
          <Tabs current={when} items={[
            { key: "upcoming", href: `/${locale}/app/events`, label: t("upcoming") },
            { key: "past", href: `/${locale}/app/events?when=past`, label: t("past") },
          ]} />
        </div>
        {events.length === 0 ? <div className="p-4"><EmptyState title={t("events.empty")} /></div> : (
          <Table>
            <caption className="sr-only">{t("events.title")}</caption>
            <THead><TR><TH>{t("fields.title")}</TH><TH>{t("fields.when")}</TH><TH>{t("fields.kind")}</TH><TH>{t("fields.tickets")}</TH><TH>{t("fields.status")}</TH></TR></THead>
            <TBody>
              {events.map((e) => (
                <TR key={e.id}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/events/${e.id}`}>{e.title}</Link></TD>
                  <TD><WhenCell start={e.start} end={e.end} locale={locale} /></TD>
                  <TD>{t(`eventKind.${e.kind}`)}</TD>
                  <TD className="tabular-nums">{e.ticketed ? `${e.checkedIn}/${e.tickets}${e.capacity ? ` (${t("max")} ${e.capacity})` : ""}` : t("events.notTicketed")}</TD>
                  <TD><SportsStatus value={e.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
