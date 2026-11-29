"use client";

import {
  ArrowUpRightIcon,
  AwardIcon,
  HandshakeIcon,
  Link2Icon,
  PercentIcon,
  TrophyIcon,
  UserPlusIcon,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { Button } from "@/components/ui/button";
import { Badge, Panel } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { BookingDto } from "@/modules/bookings/server/service";

export function UpcomingGamesWidget({
  locale,
  games,
  academies,
}: {
  locale: "en" | "ar";
  games: BookingDto[];
  academies: readonly AcademySummary[];
}) {
  const t = useTranslations("executive");
  const dtFmt = (iso: string) =>
    formatDateTime(new Date(iso), locale, undefined, { dateStyle: "medium", timeStyle: "short" });
  const moneyFmt = (minor: string, cur: string) =>
    isCurrencyCode(cur) ? formatMoney(money(BigInt(minor), cur), locale) : `${minor} ${cur}`;

  return (
    <Panel aria-labelledby="games-widget-heading" className="flex flex-col justify-between gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrophyIcon className="size-4 text-brand" aria-hidden />
          <h2 id="games-widget-heading" className="text-sm font-semibold">
            {t("widgets.upcomingGames")}
          </h2>
        </div>
        <Link
          href={`/${locale}/app/facilities`}
          className="inline-flex items-center gap-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {t("widgets.viewAll")}
          <ArrowUpRightIcon className="size-3.5" aria-hidden />
        </Link>
      </div>

      {games.length === 0 ? (
        <div className="grid gap-2.5 rounded-control border border-dashed bg-surface p-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">{t("widgets.gamesEmptyTitle")}</span>
            <Badge tone="neutral">{t("readiness.nativeTicketing")}</Badge>
          </div>
          <p className="text-muted-foreground">{t("widgets.gamesEmptyBody")}</p>
        </div>
      ) : (
        <ul className="grid gap-2">
          {games.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 rounded-control border bg-surface p-2.5 text-xs">
              <div className="grid min-w-0 gap-0.5">
                <span className="truncate font-semibold">{g.contactName ?? g.reference}</span>
                <span className="truncate text-muted-foreground">
                  {locale === "ar" ? g.resource.nameAr : g.resource.nameEn} · <span dir="ltr">{dtFmt(g.start)}</span>
                </span>
              </div>
              <div className="grid shrink-0 justify-items-end gap-0.5">
                <span className="font-mono font-semibold tabular" dir="ltr">
                  {moneyFmt(g.price.amountMinor, g.price.currency)}
                </span>
                <Badge tone="brand">{g.kind}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Compact academy strip with real AcademyLogos */}
      {academies.length > 0 ? (
        <div className="grid gap-2 border-t pt-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-muted-foreground">{t("widgets.activeAcademies")}</span>
            <Link href={`/${locale}/app/academies/directory`} className="font-medium hover:underline">
              {academies.length}
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {academies.slice(0, 7).map((a) => (
              <Link
                key={a.id}
                href={`/${locale}/app/academies/${a.id}`}
                title={locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}
                className="rounded-control transition-transform hover:scale-105"
              >
                <AcademyLogo
                  academyId={a.id}
                  slug={a.slug}
                  name={locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}
                  color={a.color}
                  logoMode={a.logoMode}
                  logoStoragePath={a.logoStoragePath}
                  size="dropdown"
                />
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </Panel>
  );
}

export function AffiliateOverviewWidget({ locale }: { locale: "en" | "ar" }) {
  const t = useTranslations("executive");

  const metrics = [
    "activeAffiliates",
    "referredBookings",
    "attributedRevenue",
    "pendingCommissions",
    "approvedCommissions",
    "paidCommissions",
  ] as const;

  return (
    <Panel aria-labelledby="affiliate-widget-heading" className="flex flex-col justify-between gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandshakeIcon className="size-4 text-brand" aria-hidden />
          <h2 id="affiliate-widget-heading" className="text-sm font-semibold">
            {t("widgets.affiliateProgram")}
          </h2>
        </div>
        <Badge tone="neutral">{t("readiness.pending")}</Badge>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        {metrics.map((m) => (
          <div key={m} className="grid gap-0.5 rounded-control border bg-surface p-2.5">
            <dt className="truncate text-[11px] text-muted-foreground">{t(`widgets.affiliateMetrics.${m}`)}</dt>
            <dd className="font-mono text-base font-bold text-muted-foreground tabular">—</dd>
          </div>
        ))}
      </dl>

      <p className="text-[11px] text-muted-foreground">{t("widgets.affiliateReadinessNote")}</p>

      <div className="flex flex-wrap gap-1.5">
        <Button type="button" variant="brand" size="sm" disabled title={t("widgets.affiliateReadinessNote")} className="h-7 gap-1 text-xs">
          <UserPlusIcon className="size-3" aria-hidden />
          {t("widgets.addAffiliate")}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled title={t("widgets.affiliateReadinessNote")} className="h-7 gap-1 text-xs">
          <Link2Icon className="size-3" aria-hidden />
          {t("widgets.shareProgramLink")}
        </Button>
        <Link
          href={`/${locale}/app/readiness`}
          className="inline-flex h-7 items-center gap-1 rounded-control border px-2.5 text-xs font-medium hover:bg-muted"
        >
          <PercentIcon className="size-3" aria-hidden />
          {t("widgets.commissionRules")}
        </Link>
      </div>
    </Panel>
  );
}

export function TopAffiliatesWidget({ locale }: { locale: "en" | "ar" }) {
  const t = useTranslations("executive");
  const [period, setPeriod] = useState<"today" | "week" | "month">("month");
  const [metric, setMetric] = useState<"revenue" | "bookings" | "commission">("revenue");

  return (
    <Panel aria-labelledby="top-affiliates-heading" className="flex flex-col justify-between gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AwardIcon className="size-4 text-brand" aria-hidden />
          <h2 id="top-affiliates-heading" className="text-sm font-semibold">
            {t("widgets.topAffiliates")}
          </h2>
        </div>
        <div className="inline-flex rounded-control border bg-surface p-0.5 text-[10px]">
          {(["today", "week", "month"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              className={cn(
                "rounded-[3px] px-1.5 py-0.5 font-medium",
                period === p ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`widgets.periods.${p}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-1 text-[11px]">
        {(["revenue", "bookings", "commission"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMetric(m)}
            aria-pressed={metric === m}
            className={cn(
              "rounded-control border px-2 py-0.5 font-medium",
              metric === m ? "border-brand bg-brand/15 text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`widgets.sortBy.${m}`)}
          </button>
        ))}
      </div>

      <div className="grid flex-1 place-content-center gap-2 rounded-control border border-dashed bg-surface p-4 text-center text-xs">
        <p className="font-medium text-foreground">{t("widgets.topAffiliatesEmptyTitle")}</p>
        <p className="text-muted-foreground">{t("widgets.topAffiliatesEmptyBody")}</p>
        <Link href={`/${locale}/app/readiness`} className="mx-auto mt-1 text-xs font-medium underline">
          {t("widgets.viewReadiness")}
        </Link>
      </div>
    </Panel>
  );
}
