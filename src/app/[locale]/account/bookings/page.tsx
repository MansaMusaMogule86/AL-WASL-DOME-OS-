import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtMoney, fmtWhen, PortalNotice, statusTone, type PortalSearch } from "@/components/portal/portal-ui";
import { Button } from "@/components/ui/button";
import { Badge, Panel } from "@/components/ui/primitives";
import { serverNowMs } from "@/modules/bookings/server/ops-series";
import { isLocale } from "@/i18n/config";
import { portalAction } from "@/modules/portal/server/actions";
import { requireCustomer } from "@/modules/portal/server/auth";
import { portalBookings, portalMe, portalPaymentMode } from "@/modules/portal/server/queries";
import { serverEnv } from "@/config/env.server";
import { stripeConfig } from "@/modules/payments/stripe";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("nav.bookings") };
}

export default async function PortalBookings({ searchParams }: { searchParams: Promise<PortalSearch> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const c = await requireCustomer(locale);
  const t = await getTranslations("portal");
  const [rows, me, mode] = await Promise.all([portalBookings(c), portalMe(c), portalPaymentMode(c)]);
  const canPayOnline = mode !== "off" && stripeConfig(serverEnv()) !== null;
  const now = serverNowMs();
  const upcoming = rows.filter((b) => new Date(b.end).getTime() > now && !["cancelled", "expired"].includes(b.status)).sort((a, b) => a.start.localeCompare(b.start));
  const past = rows.filter((b) => !upcoming.includes(b));
  const item = (b: (typeof rows)[number]) => {
    const due = BigInt(b.priceMinor) - BigInt(b.paidMinor);
    return (
      <li key={b.id} className="grid gap-2 rounded-control border px-3 py-2 text-sm sm:grid-cols-[1fr_auto] sm:items-center" data-testid="portal-booking">
        <span className="grid">
          <span className="font-medium">{fmtWhen(b.start, locale)}</span>
          <span className="text-muted-foreground">{locale === "ar" ? b.resourceAr : b.resourceEn} · <span dir="ltr">{b.reference}</span></span>
          <span className="text-xs text-muted-foreground">
            {fmtMoney(b.priceMinor, b.currency, locale)}{due > 0n && !["cancelled", "expired"].includes(b.status) ? ` · ${t("due", { amount: fmtMoney(due.toString(), b.currency, locale) })}` : ""}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone(b.status)}>{t(`status.${b.status}`)}</Badge>
          {canPayOnline && due > 0n && ["confirmed", "pending_payment", "held"].includes(b.status) && new Date(b.end).getTime() > now ? (
            <form action={portalAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="op" value="pay" />
              <input type="hidden" name="back" value="account/bookings" />
              <input type="hidden" name="booking" value={b.id} />
              <Button type="submit" variant="brand" size="sm" data-testid="portal-pay">{t("payOnline")}</Button>
            </form>
          ) : null}
          {b.canCancel ? (
            <form action={portalAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="op" value="cancel" />
              <input type="hidden" name="back" value="account/bookings" />
              <input type="hidden" name="booking" value={b.id} />
              <Button type="submit" variant="outline" size="sm" data-testid="portal-cancel">{t("cancel")}</Button>
            </form>
          ) : null}
        </span>
      </li>
    );
  };
  return (
    <>
      <PortalNotice sp={await searchParams} />
      <h1 className="text-2xl font-semibold tracking-tight">{t("nav.bookings")}</h1>
      <p className="text-sm text-muted-foreground">{t("cancelRule", { hours: me.settings.cancel_hours })}</p>
      <Panel className="grid gap-2 p-4">
        <h2 className="font-semibold">{t("upcoming")}</h2>
        {upcoming.length ? <ul className="grid gap-2">{upcoming.map(item)}</ul> : <p className="text-sm text-muted-foreground">{t("noUpcoming")}</p>}
      </Panel>
      <Panel className="grid gap-2 p-4">
        <h2 className="font-semibold">{t("past")}</h2>
        {past.length ? <ul className="grid gap-2">{past.slice(0, 50).map(item)}</ul> : <p className="text-sm text-muted-foreground">{t("noPast")}</p>}
      </Panel>
    </>
  );
}
