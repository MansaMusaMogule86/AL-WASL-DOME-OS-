import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import type { ReactNode } from "react";
import { Alert, Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getOverviewMetrics } from "@/modules/dashboard/server/metrics";

export async function generateMetadata() {
  return { title: (await getTranslations("overview"))("title") };
}

/** Metrics that need modules not built yet: shown as unavailable ("—"), never as zero. */
const UNAVAILABLE: readonly { key: string; phase: string }[] = [
  { key: "collectedPayments", phase: "04" },
  { key: "outstandingBalances", phase: "04" },
  { key: "netRevenue", phase: "04" },
  { key: "activeCustomers", phase: "03" },
  { key: "academyRevenue", phase: "04" },
  { key: "upcomingGames", phase: "06" },
  { key: "upcomingEvents", phase: "06" },
  { key: "affiliateRevenue", phase: "08" },
  { key: "pendingCommissions", phase: "08" },
  { key: "approvedCommissions", phase: "08" },
  { key: "affiliatePayouts", phase: "08" },
  { key: "partnerRevenue", phase: "08" },
  { key: "revenueTrend", phase: "04" },
  { key: "occupancyHeatmap", phase: "03" },
  { key: "recentTransactions", phase: "04" },
  { key: "intelligence", phase: "09" },
];

const STATE_TONE = { free: "success", occupied: "brand", closed: "neutral", inactive: "danger" } as const;

function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint: string }) {
  return (
    <div className="relative grid gap-1 overflow-hidden rounded-panel border bg-surface-raised p-4">
      <span aria-hidden className="absolute inset-y-0 start-0 w-1 bg-brand" />
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tabular">{value}</dd>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export default async function OverviewPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const t = await getTranslations("overview");
  const org = actor.organization;
  const isOwner = can(actor, "organization.ownership");
  const m = can(actor, "bookings.read") ? await getOverviewMetrics(actor) : null;
  const num = (n: number) => new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE").format(n);
  const time = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { dateStyle: "medium", timeStyle: "short" });
  const name = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const channelTotal = m?.channels.reduce((a, c) => a + c.count, 0) ?? 0;

  const alerts: string[] = [];
  if (m && m.openHolds > 0) alerts.push(t("alerts.holds", { count: m.openHolds }));
  if (m && m.resources.some((r) => r.state === "inactive")) alerts.push(t("alerts.inactive", { count: m.resources.filter((r) => r.state === "inactive").length }));
  if (m && m.resources.length > 0 && m.resources.every((r) => r.isDemo)) alerts.push(t("alerts.unconfirmedLayout"));

  const actions = [
    can(actor, "bookings.read") && { href: "/app/facilities", label: t("actions.availability") },
    can(actor, "staff.manage") && { href: "/app/staff", label: t("actions.inviteStaff") },
    can(actor, "audit.read") && { href: "/app/audit", label: t("actions.audit") },
  ].filter(Boolean) as { href: string; label: string }[];

  return (
    <div className="mx-auto grid max-w-7xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">
            {name(org.displayNameEn, org.displayNameAr)} · {name(org.roleNameEn, org.roleNameAr)}
            {m ? <> · <span className="tabular">{m.today}</span> ({t("dubaiTime")})</> : null}
          </p>
        </div>
        <Badge tone="success">{t("mfaOn")}</Badge>
      </div>

      {org.isDemo ? (
        <Alert tone="warning">
          <strong className="block font-medium">{t("demoTitle")}</strong>
          {t("demoBody")}
        </Alert>
      ) : null}

      {m ? (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={t("kpis")}>
            <Kpi label={t("kpi.today")} value={num(m.todayBookings)} hint={t("kpi.todayHint")} />
            <Kpi label={t("kpi.month")} value={num(m.monthBookings)} hint={t("kpi.monthHint")} />
            <Kpi
              label={t("kpi.bookedValue")}
              value={
                m.bookedValue.length === 0
                  ? num(0)
                  : m.bookedValue.map((v) => (
                      <span key={v.currency} className="block" dir="ltr">
                        {isCurrencyCode(v.currency) ? formatMoney(money(v.amountMinor, v.currency), locale) : `${v.amountMinor} ${v.currency}`}
                      </span>
                    ))
              }
              hint={t("kpi.bookedValueHint")}
            />
            <Kpi
              label={t("kpi.utilization")}
              value={
                m.utilization
                  ? `${num(Math.round((m.utilization.bookedMinutes / m.utilization.scheduledMinutes) * 100))}%`
                  : <span className="text-muted-foreground">—</span>
              }
              hint={m.utilization ? t("kpi.utilizationHint") : t("kpi.utilizationNone")}
            />
          </dl>

          <div className="grid gap-6 lg:grid-cols-5">
            <Panel aria-labelledby="live-heading" className="lg:col-span-2">
              <h2 id="live-heading" className="border-b px-4 py-3 font-medium">{t("live.title")}</h2>
              {m.resources.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{t("live.empty")}</p>
              ) : (
                <ul className="divide-y">
                  {m.resources.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0 truncate">
                        {name(r.nameEn, r.nameAr)} <span className="ms-1 font-mono text-xs text-muted-foreground">{r.code}</span>
                      </span>
                      <Badge tone={STATE_TONE[r.state]}>{t(`live.${r.state}`)}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel aria-labelledby="upcoming-heading" className="lg:col-span-3">
              <h2 id="upcoming-heading" className="border-b px-4 py-3 font-medium">{t("upcoming.title")}</h2>
              {m.upcoming.length === 0 ? (
                <p className="p-4 text-sm text-muted-foreground">{t("upcoming.empty")}</p>
              ) : (
                <ul className="divide-y">
                  {m.upcoming.map((b) => (
                    <li key={b.id} className="grid gap-0.5 px-4 py-2.5 text-sm sm:grid-cols-[1fr_auto] sm:items-center sm:gap-3">
                      <span className="min-w-0">
                        <span className="font-medium">{name(b.resourceEn, b.resourceAr)}</span>
                        <span className="text-muted-foreground"> · {time(b.start)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          <span className="font-mono" dir="ltr">{b.reference}</span>
                          {b.contactName ? ` · ${b.contactName}` : ""} · {t(`kind.${b.kind}`)} · {t(`channel.${b.channel}`)}
                        </span>
                      </span>
                      <Badge tone={b.status === "confirmed" ? "success" : "warning"}>{t(`status.${b.status}`)}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Panel aria-labelledby="sources-heading" className="grid content-start gap-3 p-4">
              <h2 id="sources-heading" className="font-medium">{t("sources.title")}</h2>
              {channelTotal === 0 ? (
                <p className="text-sm text-muted-foreground">{t("sources.empty")}</p>
              ) : (
                <ul className="grid gap-2">
                  {m.channels.map((c) => {
                    const pct = Math.round((c.count / channelTotal) * 100);
                    return (
                      <li key={c.channel} className="grid gap-1 text-sm">
                        <span className="flex justify-between">
                          <span>{t(`channel.${c.channel}`)}</span>
                          <span className="tabular text-muted-foreground">{num(c.count)} · {num(pct)}%</span>
                        </span>
                        <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel aria-labelledby="alerts-heading" className="grid content-start gap-3 p-4">
              <h2 id="alerts-heading" className="font-medium">{t("alerts.title")}</h2>
              {alerts.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("alerts.none")}</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {alerts.map((a) => (
                    <li key={a} className="rounded-control border border-warning/40 bg-warning/10 px-3 py-2">{a}</li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel aria-labelledby="actions-heading" className="grid content-start gap-3 p-4">
              <h2 id="actions-heading" className="font-medium">{t("actions.title")}</h2>
              <ul className="grid gap-2">
                {actions.map((a) => (
                  <li key={a.href}>
                    <Link href={`/${locale}${a.href}`} className="flex h-9 items-center rounded-control border px-3 text-sm font-medium hover:bg-muted">
                      {a.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </>
      ) : null}

      {isOwner ? (
        <Panel aria-labelledby="roadmap-heading" className="grid gap-3 p-4">
          <div className="grid gap-0.5">
            <h2 id="roadmap-heading" className="font-medium">{t("unavailable.title")}</h2>
            <p className="text-sm text-muted-foreground">{t("unavailable.body")}</p>
          </div>
          <dl className="grid gap-px overflow-hidden rounded-panel border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {UNAVAILABLE.map((u) => (
              <div key={u.key} className={cn("grid gap-0.5 bg-surface p-3")}>
                <dt className="text-xs text-muted-foreground">{t(`unavailable.metrics.${u.key}`)}</dt>
                <dd className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-semibold text-muted-foreground" aria-label={t("unavailable.notAvailable")}>—</span>
                  <span className="font-mono text-[10px] text-muted-foreground" dir="ltr">{t("unavailable.phase", { phase: u.phase })}</span>
                </dd>
              </div>
            ))}
          </dl>
        </Panel>
      ) : null}
    </div>
  );
}
