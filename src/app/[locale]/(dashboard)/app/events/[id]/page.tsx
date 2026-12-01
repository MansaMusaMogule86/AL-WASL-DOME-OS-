import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Amount, BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, ResourceSelect, SportsForm, SportsStatus, smallBtn, submitBtn, TextField, WhenCell } from "@/components/sports/sports-ui";
import { Alert, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { RequestForm } from "@/components/services/request-form";
import { RequestList } from "@/components/services/request-list";
import { listServiceRequests, requestCatalogue } from "@/modules/services/server/queries";
import { getEvent, resourceOptions } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.events"))("title") };
}

export default async function EventPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const e = await getEvent(actor, id);
  if (!e) notFound();
  const sp = await searchParams;
  const open = e.status === "draft" || e.status === "published";
  const manage = can(actor, "sports.manage") && open;
  const back = `app/events/${e.id}`;
  const resources = manage ? await resourceOptions(actor) : [];
  const issuedCodes = one(sp.codes).split(",").filter((c) => /^TK-[A-Z0-9]{8}$/.test(c));
  const issued = e.tickets.filter((x) => x.status !== "void").length;
  const tsv = await getTranslations("services");
  const [extras, catalogue] = await Promise.all([listServiceRequests(actor, { target: { kind: "event", id: e.id } }), open ? requestCatalogue(actor) : Promise.resolve([])]);

  const transition = (to: string, label: string, reason = false) => (
    <SportsForm op="event.transition" back={back} locale={locale} className="flex items-end gap-2">
      <input type="hidden" name="eventId" value={e.id} /><input type="hidden" name="to" value={to} />
      {reason ? <TextField id={`er-${to}`} name="reason" label={t("fields.reason")} required maxLength={500} /> : null}
      <button type="submit" className={to === "cancelled" ? dangerBtn : to === "published" ? submitBtn : smallBtn}>{label}</button>
    </SportsForm>
  );

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={e.title}
        subtitle={<><Link href={`/${locale}/app/events`} className="underline-offset-4 hover:underline">{t("events.title")}</Link> · {t(`eventKind.${e.kind}`)}</>}
        actions={<SportsStatus value={e.status} />} />
      <BookingNotice sp={sp} />
      {issuedCodes.length ? (
        <Alert tone="success" role="status">
          <span className="block font-medium">{t("events.codesIssued")}</span>
          <span className="font-mono text-sm" dir="ltr">{issuedCodes.join("  ")}</span>
        </Alert>
      ) : null}
      <Panel className="grid gap-2 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <p><span className="block text-xs text-muted-foreground">{t("fields.when")}</span><WhenCell start={e.start} end={e.end} locale={locale} /></p>
        <p><span className="block text-xs text-muted-foreground">{t("fields.capacity")}</span>{e.capacity ?? "—"}</p>
        <p><span className="block text-xs text-muted-foreground">{t("fields.tickets")}</span>{e.ticketed ? `${issued}` : t("events.notTicketed")}</p>
        {e.organizerName ? <p><span className="block text-xs text-muted-foreground">{t("fields.organizer")}</span>{e.organizerName} <span dir="ltr">{e.organizerPhone}</span></p> : null}
        {e.description ? <p className="sm:col-span-4 whitespace-pre-line">{e.description}</p> : null}
        {e.cancellationReason ? <p className="sm:col-span-4"><span className="block text-xs text-muted-foreground">{t("fields.reason")}</span>{e.cancellationReason}</p> : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("events.spaces")}</h2>
        {e.resources.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("events.noSpaces")}</p> : (
          <ul className="divide-y">
            {e.resources.map((r) => (
              <li key={r.id} className="flex flex-wrap items-end gap-3 p-3">
                <span className="font-medium">{locale === "ar" ? r.nameAr : r.nameEn}</span>
                <span className="text-xs text-muted-foreground" dir="ltr">{r.reference}</span>
                <SportsStatus value={r.status} />
                {manage && r.status === "confirmed" ? (
<MoreActions label={t("events.release")}>
                  <SportsForm op="event.removeResource" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="eventId" value={e.id} /><input type="hidden" name="eventResourceId" value={r.id} />
                    <TextField id={`rr-${r.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                    <button type="submit" className={smallBtn}>{t("events.release")}</button>
                  </SportsForm>
</MoreActions>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {manage ? (
          <SportsForm op="event.addResource" back={back} locale={locale} className="flex flex-wrap items-end gap-2 border-t p-3">
            <input type="hidden" name="eventId" value={e.id} />
            <ResourceSelect id="ev-res" resources={resources} locale={locale} label={t("fields.pitch")} />
            <button type="submit" className={smallBtn}>{t("events.bookSpace")}</button>
          </SportsForm>
        ) : null}
      </Panel>

      {e.ticketed ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("events.ticketTypes")}</h2>
          {e.types.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("events.noTypes")}</p> : (
            <Table>
              <caption className="sr-only">{t("events.ticketTypes")}</caption>
              <THead><TR><TH>{t("fields.name")}</TH><TH>{t("fields.price")}</TH><TH>{t("fields.issued")}</TH></TR></THead>
              <TBody>
                {e.types.map((tt) => (
                  <TR key={tt.id}>
                    <TD className="font-medium">{tt.name}</TD>
                    <TD>{tt.priceMinor !== "0" ? <Amount minor={tt.priceMinor} currency={tt.currency} locale={locale} /> : t("free")}</TD>
                    <TD className="tabular-nums">{tt.issued}/{tt.quantity}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          {manage ? (
            <SportsForm op="ticketType.create" back={back} locale={locale} className="flex flex-wrap items-end gap-2 border-t p-3">
              <input type="hidden" name="eventId" value={e.id} />
              <TextField id="tt-name" name="name" label={t("fields.name")} required maxLength={80} />
              <TextField id="tt-price" name="price" label={t("fields.price")} hint={t("moneyNotCollected")} placeholder="0.00" dir="ltr" />
              <TextField id="tt-qty" name="quantity" type="number" min={1} max={10000} label={t("fields.quantity")} required defaultValue={100} />
              <button type="submit" className={smallBtn}>{t("events.addType")}</button>
            </SportsForm>
          ) : null}
        </Panel>
      ) : null}

      {e.ticketed && manage && e.status === "published" && e.types.length ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("events.issue")}</h2>
          <SportsForm op="tickets.issue" back={back} locale={locale} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="eventId" value={e.id} />
            <Field label={t("fields.ticketType")} htmlFor="ti-type">
              <Select id="ti-type" name="ticketTypeId">{e.types.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            </Field>
            <TextField id="ti-count" name="count" type="number" min={1} max={20} label={t("fields.quantity")} required defaultValue={1} className="w-24" />
            <TextField id="ti-name" name="holderName" label={t("fields.holder")} required maxLength={120} />
            <TextField id="ti-phone" name="holderPhone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
            <button type="submit" className={submitBtn}>{t("events.issueBtn")}</button>
          </SportsForm>
          <p className="mt-2 text-xs text-muted-foreground">{t("events.paymentNote")}</p>
        </Panel>
      ) : null}

      {e.ticketed ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("fields.tickets")}</h2>
          {e.tickets.length === 0 ? <div className="p-4"><EmptyState title={t("events.noTickets")} /></div> : (
            <Table>
              <caption className="sr-only">{t("fields.tickets")}</caption>
              <THead><TR><TH>{t("fields.code")}</TH><TH>{t("fields.holder")}</TH><TH>{t("fields.ticketType")}</TH><TH>{t("fields.payment")}</TH><TH>{t("fields.status")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
              <TBody>
                {e.tickets.map((x) => (
                  <TR key={x.id}>
                    <TD className="font-mono text-xs" dir="ltr"><Link className="underline-offset-4 hover:underline" href={`/${locale}/app/ticketing/tickets/${x.id}`} aria-label={t("ticketing.openTicket", { code: x.code })}>{x.code}</Link></TD>
                    <TD>{x.holder} {x.phone ? <span dir="ltr" className="text-xs text-muted-foreground">{x.phone}</span> : null}</TD>
                    <TD>{x.type}</TD>
                    <TD><SportsStatus value={x.payment} /></TD>
                    <TD><SportsStatus value={x.status} /></TD>
                    {manage ? <TD>{x.status === "issued" ? (
<MoreActions label={t("events.void")}>
                      <SportsForm op="ticket.void" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="eventId" value={e.id} /><input type="hidden" name="ticketId" value={x.id} />
                        <TextField id={`v-${x.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                        <button type="submit" className={smallBtn}>{t("events.void")}</button>
                      </SportsForm>
</MoreActions>
                    ) : null}</TD> : null}
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
      ) : null}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="font-medium">{tsv("panelTitle", { kind: locale === "en" ? tsv("kind.event").toLowerCase() : tsv("kind.event") })}</h2>
          <Link className="text-sm underline-offset-2 hover:underline" href={`/${locale}/app/requests`}>{tsv("openAll")}</Link>
        </div>
        <RequestList rows={extras} locale={locale} back={back} showTarget={false}
          canDecide={can(actor, "bookings.modify") || can(actor, "sports.manage")} canCharge={can(actor, "pos.sell")} />
        {open && (can(actor, "bookings.create") || can(actor, "sports.manage")) ? (
          <div className="border-t"><RequestForm locale={locale} back={back} catalogue={catalogue} target={`event:${e.id}`} /></div>) : null}
      </Panel>

      {manage ? (
        <Panel className="flex flex-wrap items-end gap-4 p-4">
          {e.status === "draft" ? transition("published", t("events.publish")) : null}
          {e.status === "published" ? transition("draft", t("events.unpublish")) : null}
          {e.status === "published" ? transition("completed", t("events.complete")) : null}
          {transition("cancelled", t("events.cancel"), true)}
        </Panel>
      ) : null}
    </div>
  );
}
