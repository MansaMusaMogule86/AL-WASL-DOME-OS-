import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { EmptyState } from "@/components/shared/states";
import { Alert, Badge, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { addDays, businessDateOf, DateError, formatDateTime, parseBusinessDate, type BusinessDate } from "@/lib/dates";
import { getAvailability, listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("facilities"))("title") };
}

const STATE_STYLE: Record<string, string> = {
  available: "bg-success/15 border-success/40",
  booked: "bg-primary text-primary-foreground border-primary",
  closed: "bg-warning/25 border-warning/50 [background-image:repeating-linear-gradient(45deg,transparent_0_4px,rgb(0_0_0/0.12)_4px_6px)]",
  past: "bg-muted border-border",
  unavailable: "bg-danger/15 border-danger/40",
};

function safeDate(value: string | undefined): BusinessDate {
  try {
    return value ? parseBusinessDate(value) : businessDateOf(new Date());
  } catch (e) {
    if (e instanceof DateError) return businessDateOf(new Date());
    throw e;
  }
}

export default async function FacilitiesPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("facilities");
  const date = safeDate((await searchParams).date);
  const resources = await listResources(actor);
  const grids = await Promise.all(
    resources.map(async (r) => ({ resource: r, slots: await getAvailability(actor, { resourceId: r.id, date, channel: "reception" }) })),
  );
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  const time = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { timeStyle: "short" });
  const allDemo = resources.length > 0 && resources.every((r) => r.isDemo);
  const today = businessDateOf(new Date());

  return (
    <div className="mx-auto grid max-w-7xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>

      {allDemo ? (
        <Alert tone="warning">
          <strong className="block font-medium">{t("unconfirmedTitle")}</strong>
          {t("unconfirmedBody")}
        </Alert>
      ) : null}

      {resources.length === 0 ? (
        <EmptyState title={t("empty")} description={t("emptyHint")} />
      ) : (
        <>
          <Panel aria-labelledby="resources-heading">
            <h2 id="resources-heading" className="border-b px-4 py-3 font-medium">
              {t("resources")}
            </h2>
            <Table>
              <THead>
                <TR>
                  <TH>{t("resource")}</TH>
                  <TH>{t("units")}</TH>
                  <TH>{t("slot")}</TH>
                  <TH>{t("duration")}</TH>
                  <TH>{t("buffer")}</TH>
                  <TH>{t("status")}</TH>
                </TR>
              </THead>
              <TBody>
                {resources.map((r) => (
                  <TR key={r.id}>
                    <TD className="font-medium">
                      {name(r)} <span className="ms-1 font-mono text-xs text-muted-foreground">{r.code}</span>
                    </TD>
                    <TD dir="ltr" className="text-start font-mono text-xs">
                      {r.units.join(" + ")}
                    </TD>
                    <TD className="tabular">{t("minutes", { count: r.slotMinutes })}</TD>
                    <TD className="tabular">{t("durationRange", { min: r.minDurationMinutes, max: r.maxDurationMinutes })}</TD>
                    <TD className="tabular">{t("minutes", { count: r.bufferMinutes })}</TD>
                    <TD>
                      <Badge tone={r.status === "active" ? "success" : "neutral"}>{t(r.status === "active" ? "active" : "inactive")}</Badge>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Panel>

          <Panel aria-labelledby="availability-heading" className="grid gap-4 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="availability-heading" className="font-medium">
                {t("availability")} · <span className="tabular">{date}</span>
              </h2>
              <form className="flex flex-wrap items-end gap-2" method="get">
                <Link className="rounded-control border px-3 py-1.5 text-sm hover:bg-muted" href={`?date=${addDays(date, -1)}`}>
                  {t("previousDay")}
                </Link>
                <Link className="rounded-control border px-3 py-1.5 text-sm hover:bg-muted" href={`?date=${today}`}>
                  {t("today")}
                </Link>
                <Link className="rounded-control border px-3 py-1.5 text-sm hover:bg-muted" href={`?date=${addDays(date, 1)}`}>
                  {t("nextDay")}
                </Link>
                <label className="grid gap-1 text-sm">
                  <span className="sr-only">{t("date")}</span>
                  <input type="date" name="date" defaultValue={date} className="h-8 rounded-control border border-input bg-background px-2 text-sm" />
                </label>
                <button type="submit" className="h-8 rounded-control bg-primary px-3 text-sm text-primary-foreground">
                  {t("show")}
                </button>
              </form>
            </div>

            <ul className="flex flex-wrap gap-3 text-xs" aria-label={t("legend")}>
              {Object.keys(STATE_STYLE).map((s) => (
                <li key={s} className="flex items-center gap-1.5">
                  <span aria-hidden className={`inline-block size-3 rounded-sm border ${STATE_STYLE[s]}`} />
                  {t(`state.${s}`)}
                </li>
              ))}
            </ul>

            <div className="grid gap-4">
              {grids.map(({ resource, slots }) => {
                const count = (s: string) => slots.filter((x) => x.status === s).length;
                return (
                  <section key={resource.id} aria-label={name(resource)} className="grid gap-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="font-medium">{name(resource)}</span>
                      <span className="text-xs text-muted-foreground">
                        {slots.length === 0
                          ? t("noHours")
                          : t("summary", { available: count("available"), booked: count("booked"), closed: count("closed") })}
                      </span>
                    </div>
                    {slots.length > 0 ? (
                      <ol className="flex gap-0.5 overflow-x-auto pb-1" dir="ltr">
                        {slots.map((s) => (
                          <li
                            key={s.start}
                            title={t("slotLabel", { time: `${time(s.start)}–${time(s.end)}`, status: t(`state.${s.status}`) })}
                            className={`h-8 min-w-6 flex-1 rounded-sm border ${STATE_STYLE[s.status]}`}
                          >
                            <span className="sr-only">
                              {t("slotLabel", { time: `${time(s.start)}–${time(s.end)}`, status: t(`state.${s.status}`) })}
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    {slots.length > 0 ? (
                      <div className="flex justify-between text-[11px] text-muted-foreground tabular" dir="ltr">
                        <span>{time(slots[0]!.start)}</span>
                        <span>{time(slots.at(-1)!.end)}</span>
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
