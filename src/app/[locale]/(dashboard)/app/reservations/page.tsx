import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingKind, BookingNotice, BookingStatus, Amount, When, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { addDays, businessDateOf } from "@/lib/dates";
import { listReservations } from "@/modules/bookings/server/ops";
import { listResources } from "@/modules/bookings/server/service";
import { safeBusinessDate } from "@/modules/dashboard/server/executive";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.reservations") };
}

const STATUSES = ["held", "pending_payment", "confirmed", "checked_in", "completed", "cancelled", "no_show", "expired"];
const KINDS = ["customer", "academy", "event", "game", "internal", "external_channel"];

/** Canonical reservation list (implementation module 02): search, filter and open any booking. */
export default async function ReservationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("bookingOps");
  const sp = await searchParams;
  const today = businessDateOf(new Date());
  const from = safeBusinessDate(one(sp.from) || undefined, addDays(today, -7));
  const to = safeBusinessDate(one(sp.to) || undefined, addDays(today, 30));
  const q = one(sp.q).trim().slice(0, 80);
  const status = STATUSES.includes(one(sp.status)) ? one(sp.status) : "";
  const kind = KINDS.includes(one(sp.kind)) ? one(sp.kind) : "";
  const resourceId = UUID_RE.test(one(sp.resource)) ? one(sp.resource) : "";
  const rangeOk = to >= from && (Date.parse(to) - Date.parse(from)) / 86_400_000 <= 92;

  const resources = await listResources(actor);
  const rows = rangeOk
    ? await listReservations(actor, { from, to, q: q || undefined, status: status || undefined, kind: kind || undefined, resourceId: resourceId || undefined })
    : [];
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("reservations.title")} subtitle={t("reservations.subtitle")} />
      <BookingNotice sp={sp} />
      {!rangeOk ? <Alert tone="warning">{t("reservations.badRange")}</Alert> : null}
      <form method="get" className="flex flex-wrap items-end gap-2" data-tour="reservations-filters">
        <label className="grid gap-1 text-xs font-medium">{t("fields.search")}
          <Input name="q" defaultValue={q} placeholder={t("reservations.searchHint")} className="w-60" maxLength={80} />
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.from")}
          <Input type="date" name="from" defaultValue={from} className="w-40" />
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.to")}
          <Input type="date" name="to" defaultValue={to} className="w-40" />
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.facility")}
          <Select name="resource" defaultValue={resourceId} className="w-44">
            <option value="">{t("filters.all")}</option>
            {resources.map((r) => <option key={r.id} value={r.id}>{name(r)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.status")}
          <Select name="status" defaultValue={status} className="w-40">
            <option value="">{t("filters.all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </Select>
        </label>
        <label className="grid gap-1 text-xs font-medium">{t("fields.source")}
          <Select name="kind" defaultValue={kind} className="w-40">
            <option value="">{t("filters.all")}</option>
            {KINDS.map((k) => <option key={k} value={k}>{t(`kind.${k}`)}</option>)}
          </Select>
        </label>
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
      </form>
      {rows.length === 0 ? (
        <EmptyState title={t("reservations.empty")} description={t("reservations.emptyHint")} />
      ) : (
        <Panel className="overflow-x-auto" data-tour="reservations-table">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.reference")}</TH>
                <TH>{t("fields.when")}</TH>
                <TH>{t("fields.facility")}</TH>
                <TH>{t("fields.customer")}</TH>
                <TH>{t("fields.source")}</TH>
                <TH>{t("fields.status")}</TH>
                <TH className="text-end">{t("fields.amount")}</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((b) => (
                <TR key={b.id}>
                  <TD className="font-mono text-xs">
                    <Link className="underline-offset-2 hover:underline" href={`/${locale}/app/reservations/${b.id}`}>{b.reference}</Link>
                  </TD>
                  <TD><When start={b.start} end={b.end} locale={locale} /></TD>
                  <TD className="whitespace-nowrap">{name(b.resource)}</TD>
                  <TD className="max-w-48 truncate" title={b.contactName ?? undefined}>{b.contactName ?? "—"}</TD>
                  <TD className="whitespace-nowrap"><BookingKind kind={b.kind} /></TD>
                  <TD><BookingStatus status={b.status} /></TD>
                  <TD className="text-end"><Amount minor={b.price.amountMinor} currency={b.price.currency} locale={locale} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {rows.length >= 200 ? <p className="border-t px-4 py-2 text-xs text-muted-foreground">{t("reservations.capped")}</p> : null}
        </Panel>
      )}
    </div>
  );
}
