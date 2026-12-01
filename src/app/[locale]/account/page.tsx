import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { fmtMoney, fmtWhen, PortalNotice, statusTone, type PortalSearch } from "@/components/portal/portal-ui";
import { Badge, Panel } from "@/components/ui/primitives";
import { serverNowMs } from "@/modules/bookings/server/ops-series";
import { isLocale } from "@/i18n/config";
import { requireCustomer } from "@/modules/portal/server/auth";
import { portalBookings, portalMe } from "@/modules/portal/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("portal"))("title") };
}

/** D-064 portal home: next bookings, membership, packages, points and credit. */
export default async function AccountHome({ searchParams }: { searchParams: Promise<PortalSearch> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const c = await requireCustomer(locale);
  const t = await getTranslations("portal");
  const [me, bookings] = await Promise.all([portalMe(c), portalBookings(c)]);
  const now = serverNowMs();
  const upcoming = bookings.filter((b) => new Date(b.start).getTime() > now && ["confirmed", "held", "pending_payment", "checked_in"].includes(b.status))
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, 3);
  const welcome = locale === "ar" ? me.settings.welcome_ar ?? me.settings.welcome_en : me.settings.welcome_en;
  const active = me.memberships.filter((m) => m.status === "active");
  return (
    <>
      <PortalNotice sp={await searchParams} />
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight" dir="auto">{t("hello", { name: me.customer.full_name.replace(/^DEMO\s+/, "").split(" ")[0] ?? "" })}</h1>
        {welcome ? <p className="text-sm text-muted-foreground" dir="auto">{welcome}</p> : null}
      </div>
      <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
        <Panel className="grid content-start gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">{t("upcoming")}</h2>
            <Link href={`/${locale}/account/book`} className="rounded-control bg-brand px-3 py-1.5 text-sm font-semibold text-brand-foreground" data-testid="portal-book-cta">{t("bookNow")}</Link>
          </div>
          {upcoming.length === 0 ? <p className="text-sm text-muted-foreground">{t("noUpcoming")}</p> : (
            <ul className="grid gap-2">
              {upcoming.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-control border px-3 py-2 text-sm">
                  <span className="grid">
                    <span className="font-medium">{fmtWhen(b.start, locale)}</span>
                    <span className="text-muted-foreground">{locale === "ar" ? b.resourceAr : b.resourceEn} · <span dir="ltr">{b.reference}</span></span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular">{fmtMoney(b.priceMinor, b.currency, locale)}</span>
                    <Badge tone={statusTone(b.status)}>{t(`status.${b.status}`)}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link href={`/${locale}/account/bookings`} className="text-sm font-medium underline">{t("allBookings")}</Link>
        </Panel>
        <div className="grid content-start gap-4">
          <Panel className="grid gap-2 p-4">
            <h2 className="font-semibold">{t("membership")}</h2>
            {active.length === 0 ? <p className="text-sm text-muted-foreground">{t("noMembership")}</p> : active.map((m) => (
              <div key={m.id} className="grid gap-0.5 rounded-control border-s-4 px-3 py-2 text-sm" style={{ borderInlineStartColor: m.color ?? undefined }}>
                <span className="font-medium" dir="auto">{locale === "ar" ? m.plan_ar ?? m.plan_en : m.plan_en}</span>
                <span className="text-muted-foreground">{t("validUntil", { date: m.ends_on })}</span>
                {m.card_number ? <span className="font-mono text-xs" dir="ltr">{m.card_number}</span> : null}
              </div>
            ))}
          </Panel>
          <Panel className="grid gap-2 p-4 text-sm">
            <h2 className="font-semibold">{t("wallet")}</h2>
            <div className="flex justify-between"><span className="text-muted-foreground">{t("points")}</span><span className="tabular font-semibold">{me.loyalty_points}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{t("credit")}</span><span className="tabular font-semibold">{fmtMoney(me.credit_minor, "AED", locale)}</span></div>
            {me.packages.filter((p) => p.status === "active").map((p, i) => (
              <div key={i} className="flex justify-between"><span dir="auto">{locale === "ar" ? p.name_ar ?? p.name_en : p.name_en}</span><span className="tabular">{t("sessionsLeft", { count: p.remaining })}</span></div>
            ))}
          </Panel>
        </div>
      </div>
    </>
  );
}
