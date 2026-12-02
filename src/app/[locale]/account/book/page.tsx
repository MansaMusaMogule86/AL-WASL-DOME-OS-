import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtMoney, fmtTime, one, PortalNotice, type PortalSearch } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { Field, Panel, Select } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { addDays, businessDateOf, formatDateTime, parseBusinessDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { portalAction } from "@/modules/portal/server/actions";
import { requireCustomer } from "@/modules/portal/server/auth";
import { portalAvailability, portalMe, portalPaymentMode, portalResources } from "@/modules/portal/server/queries";
import { serverEnv } from "@/config/env.server";
import { stripeConfig } from "@/modules/payments/stripe";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("nav.book") };
}

const hhmm = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Dubai" }).format(new Date(iso));

/** D-064: pick a pitch, a day and a free slot; the engine re-checks everything when the booking is made. */
export default async function BookPage({ searchParams }: { searchParams: Promise<PortalSearch> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const c = await requireCustomer(locale);
  const t = await getTranslations("portal");
  const sp = await searchParams;
  const [me, resources, mode] = await Promise.all([portalMe(c), portalResources(c), portalPaymentMode(c)]);
  const payReady = stripeConfig(serverEnv()) !== null;
  const payFirst = mode === "required";
  const today = businessDateOf(new Date());
  const days = Array.from({ length: Math.min(me.settings.booking_days, 30) + 1 }, (_, i) => addDays(today, i));
  const resource = resources.find((r) => r.id === one(sp.resource)) ?? resources[0];
  const dateParam = one(sp.date);
  const date = days.find((d) => d === dateParam) ?? today;
  const slots = resource ? await portalAvailability(c, resource.id, date).catch(() => []) : [];
  const start = one(sp.start);
  const href = (q: Record<string, string>) => `/${locale}/account/book?${new URLSearchParams({ resource: resource?.id ?? "", date, ...q })}`;
  const chip = (on: boolean) => cn("shrink-0 rounded-control border px-3 py-2 text-sm", on ? "border-brand bg-brand/10 font-semibold" : "hover:bg-muted");

  // Durations that fit consecutive free slots from the chosen start.
  const idx = slots.findIndex((s) => s.status === "available" && hhmm(s.start) === start);
  const options: { minutes: number; priceMinor: bigint; end: string }[] = [];
  if (resource && idx >= 0) {
    let total = 0n;
    for (let k = idx; k < slots.length && slots[k]!.status === "available" && slots[k]!.priceMinor != null; k++) {
      total += BigInt(slots[k]!.priceMinor!);
      const minutes = (k - idx + 1) * resource.slotMinutes;
      if (minutes > resource.maxMinutes) break;
      if (minutes >= resource.minMinutes) options.push({ minutes, priceMinor: total, end: slots[k]!.end });
    }
  }
  const currency = slots[0]?.currency ?? "AED";

  return (
    <>
      <PortalNotice sp={sp} />
      <h1 className="text-2xl font-semibold tracking-tight">{t("bookTitle")}</h1>
      {resources.length === 0 ? <Panel className="p-4 text-sm text-muted-foreground">{t("noResources")}</Panel> : (
        <>
          <section className="grid gap-2" aria-label={t("pitch")}>
            <h2 className="text-sm font-semibold text-muted-foreground">{t("pitch")}</h2>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {resources.map((r) => (
                <Link key={r.id} href={`/${locale}/account/book?${new URLSearchParams({ resource: r.id, date })}`} className={chip(r.id === resource?.id)} data-testid="portal-resource">
                  <span className="block font-medium">{locale === "ar" ? r.nameAr : r.nameEn}</span>
                  <span className="block text-xs text-muted-foreground">{locale === "ar" ? r.facilityAr : r.facilityEn}{r.capacity ? ` · ${t("players", { count: r.capacity })}` : ""}</span>
                </Link>
              ))}
            </div>
          </section>
          <section className="grid gap-2" aria-label={t("day")}>
            <h2 className="text-sm font-semibold text-muted-foreground">{t("day")}</h2>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {days.map((d) => (
                <Link key={d} href={`/${locale}/account/book?${new URLSearchParams({ resource: resource?.id ?? "", date: d })}`} className={chip(d === date)}>
                  {formatDateTime(new Date(`${d}T08:00:00Z`), locale, undefined, { weekday: "short", day: "numeric", month: "short" })}
                </Link>
              ))}
            </div>
          </section>
          <Panel className="grid gap-3 p-4">
            <h2 className="font-semibold">{t("freeTimes", { date: formatDateTime(new Date(`${parseBusinessDate(date)}T08:00:00Z`), locale, undefined, { dateStyle: "full" }) })}</h2>
            {slots.filter((s) => s.status === "available").length === 0 ? <p className="text-sm text-muted-foreground">{t("noSlots")}</p> : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {slots.filter((s) => s.status !== "past").map((s) => s.status === "available" ? (
                  <Link key={s.start} href={href({ start: hhmm(s.start) })} className={cn(chip(hhmm(s.start) === start), "text-center")} data-testid="portal-slot">
                    <span className="block font-medium tabular" dir="ltr">{fmtTime(s.start, locale)}</span>
                    {s.priceMinor ? <span className="block text-[11px] text-muted-foreground">{fmtMoney(s.priceMinor, s.currency, locale)}</span> : null}
                  </Link>
                ) : (
                  <span key={s.start} className="rounded-control border border-dashed px-3 py-2 text-center text-sm text-muted-foreground line-through opacity-60" dir="ltr">{fmtTime(s.start, locale)}</span>
                ))}
              </div>
            )}
          </Panel>
          {idx >= 0 && resource ? (
            <Panel className="grid gap-3 p-4" data-testid="portal-confirm">
              <h2 className="font-semibold">{t("confirmTitle")}</h2>
              {options.length === 0 ? <p className="text-sm text-muted-foreground">{t("tooShort", { minutes: resource.minMinutes })}</p> : (
                <form action={portalAction} className="grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="op" value="book" />
                  <input type="hidden" name="back" value="account/book" />
                  <input type="hidden" name="resource" value={resource.id} />
                  <input type="hidden" name="date" value={date} />
                  <input type="hidden" name="start" value={start} />
                  <input type="hidden" name="key" value={randomUUID()} />
                  <Field label={t("duration")} htmlFor="minutes">
                    <Select id="minutes" name="minutes" defaultValue={String(options[0]!.minutes)}>
                      {options.map((o) => (
                        <option key={o.minutes} value={o.minutes}>
                          {t("durationOption", { minutes: o.minutes, end: fmtTime(o.end, locale), price: fmtMoney(o.priceMinor.toString(), currency, locale) })}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("notes")} htmlFor="notes">
                    <input id="notes" name="notes" maxLength={500} className="h-9 rounded-control border border-input bg-background px-3 text-sm" dir="auto" />
                  </Field>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    {payFirst ? (payReady ? t("payByCard") : t("paymentUnavailableNow")) : t("payAtVenue", { hours: me.settings.cancel_hours })}
                    {!payFirst && mode === "optional" && payReady ? ` ${t("payOnlineLater")}` : ""}
                  </p>
                  <Button type="submit" variant="brand" className="sm:col-span-2" disabled={payFirst && !payReady} data-testid="portal-book-submit">
                    {payFirst ? t("bookAndPay") : t("confirmBooking")}
                  </Button>
                </form>
              )}
            </Panel>
          ) : null}
        </>
      )}
    </>
  );
}
