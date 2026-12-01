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
import { shortFacilityLabel } from "@/components/dashboard/executive/labels";
import { Badge, Panel } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { formatMoney, isCurrencyCode, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AcademySummary } from "@/modules/academies/server/queries";
import type { AffiliateSummary } from "@/modules/affiliates/server/queries";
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
    <Panel aria-labelledby="games-widget-heading" className="flex h-full flex-col justify-between gap-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrophyIcon className="size-4 text-brand" aria-hidden />
          <h2 id="games-widget-heading" className="text-[15px] font-semibold">
            {t("widgets.upcomingGames")}
          </h2>
        </div>
        <Link
          href={`/${locale}/app/facilities`}
          className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {t("widgets.viewAll")}
          <ArrowUpRightIcon className="size-3.5" aria-hidden />
        </Link>
      </div>

      {games.length === 0 ? (
        <div className="grid flex-1 place-content-center gap-1.5 rounded-control border border-dashed bg-surface p-3.5 text-center text-xs">
          <span className="font-medium text-foreground">{t("widgets.gamesEmptyTitle")}</span>
          <p className="text-muted-foreground">{t("widgets.gamesEmptyBody")}</p>
        </div>
      ) : (
        <ul className="grid gap-2">
          {games.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-2 rounded-control border bg-surface p-2 text-xs">
              <div className="grid min-w-0 gap-0.5">
                <span className="truncate font-semibold">{g.contactName ?? g.reference}</span>
                <span className="truncate text-muted-foreground">
                  {shortFacilityLabel(g.resource.nameEn, g.resource.nameAr, locale)} · <span dir="ltr">{dtFmt(g.start)}</span>
                </span>
              </div>
              <span className="shrink-0 font-mono font-semibold tabular-nums" dir="ltr">
                {moneyFmt(g.price.amountMinor, g.price.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {academies.length > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t pt-2.5">
          <div className="relative flex items-center gap-1.5 overflow-x-auto">
            {academies.slice(0, 6).map((a) => (
              <Link
                key={a.id}
                href={`/${locale}/app/academies/${a.id}`}
                title={locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}
                className="shrink-0 rounded-control transition-opacity hover:opacity-85"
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
          <Link href={`/${locale}/app/academies/directory`} className="shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground hover:text-foreground">
            {academies.length} {t("hero.academies")}
          </Link>
        </div>
      ) : null}
    </Panel>
  );
}

/** Compact Affiliate Program card: single honest readiness state + primary actions (no 6 empty boxes). */
/** Affiliate programme at a glance (D-058): live figures when the viewer may see affiliates. */
export function AffiliateOverviewWidget({ locale, summary }: { locale: "en" | "ar"; summary: AffiliateSummary | null }) {
  const t = useTranslations("executive");
  const m = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const base = `/${locale}/app/affiliates`;
  const attention = summary ? summary.pendingCount + summary.payoutsDraft + summary.payoutsAwaitingSecond + summary.payoutsToPay : 0;

  return (
    <Panel aria-labelledby="affiliate-widget-heading" className="flex h-full flex-col justify-between gap-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HandshakeIcon className="size-4 text-brand" aria-hidden />
          <h2 id="affiliate-widget-heading" className="text-[15px] font-semibold">
            {t("widgets.affiliateProgram")}
          </h2>
        </div>
        {summary ? (
          <Badge tone={attention ? "warning" : "success"} dot>{attention ? t("widgets.affToDo", { n: attention }) : t("widgets.affAllClear")}</Badge>
        ) : null}
      </div>

      {summary ? (
        <dl className="grid flex-1 grid-cols-2 gap-2 text-xs">
          {([
            [t("widgets.affActive"), String(summary.activeAffiliates)],
            [t("widgets.affReferred", { n: summary.referredMonth }), m(summary.referredValueMonthMinor)],
            [t("widgets.affEarned"), m(summary.earnedMonthMinor)],
            [t("widgets.affOwed"), m((BigInt(summary.owedMinor) + BigInt(summary.pendingMinor)).toString())],
          ] as const).map(([label, value]) => (
            <div key={label} className="grid gap-0.5 rounded-control border bg-surface p-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="grid flex-1 place-content-center gap-1.5 rounded-control border border-dashed bg-surface p-3.5 text-center text-xs">
          <p className="text-muted-foreground">{t("widgets.affNoAccess")}</p>
        </div>
      )}

      {summary ? (
        <div className="flex flex-wrap gap-1.5">
          <Link href={`${base}/directory`} className="inline-flex h-7 items-center gap-1 rounded-control bg-brand px-2.5 text-xs font-medium text-brand-foreground hover:bg-brand-hover">
            <UserPlusIcon className="size-3" aria-hidden />{t("widgets.addAffiliate")}
          </Link>
          <Link href={`${base}/referrals`} className="inline-flex h-7 items-center gap-1 rounded-control border px-2.5 text-xs font-medium hover:bg-muted">
            <Link2Icon className="size-3" aria-hidden />{t("widgets.affCodes")}
          </Link>
          <Link href={`${base}/rules`} className="inline-flex h-7 items-center gap-1 rounded-control border px-2.5 text-xs font-medium hover:bg-muted">
            <PercentIcon className="size-3" aria-hidden />{t("widgets.commissionRules")}
          </Link>
          <Link href={base} className="ms-auto inline-flex h-7 items-center gap-1 text-xs font-medium underline-offset-2 hover:underline">
            {t("widgets.affOpen")}<ArrowUpRightIcon className="size-3 rtl:-scale-x-100" aria-hidden />
          </Link>
        </div>
      ) : null}
    </Panel>
  );
}

export function TopAffiliatesWidget({ locale, summary }: { locale: "en" | "ar"; summary: AffiliateSummary | null }) {
  const t = useTranslations("executive");
  const [period, setPeriod] = useState<"today" | "week" | "month">("month");
  const rows = summary?.top[period] ?? [];
  const m = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);

  return (
    <Panel aria-labelledby="top-affiliates-heading" className="flex h-full flex-col justify-between gap-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AwardIcon className="size-4 text-brand" aria-hidden />
          <h2 id="top-affiliates-heading" className="text-[15px] font-semibold">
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

      {rows.length ? (
        <ol className="grid flex-1 content-start gap-1.5 text-xs">
          {rows.map((a, i) => (
            <li key={a.id} className="flex items-center gap-2 rounded-control border bg-surface p-2">
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand/15 text-[10px] font-semibold">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{a.name}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">{t("widgets.affBookings", { n: a.bookings })}</span>
              <span className="shrink-0 font-semibold tabular-nums">{m(a.valueMinor)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="grid flex-1 place-content-center gap-1.5 rounded-control border border-dashed bg-surface p-3.5 text-center text-xs">
          <p className="font-medium text-foreground">{t("widgets.topAffiliatesEmptyTitle")}</p>
          <p className="text-muted-foreground">{summary ? t("widgets.affNoneInPeriod") : t("widgets.affNoAccess")}</p>
        </div>
      )}
      {summary ? (
        <Link href={`/${locale}/app/affiliates/performance`} className="text-xs font-medium underline-offset-2 hover:underline">
          {t("widgets.affPerformance")}
        </Link>
      ) : null}
    </Panel>
  );
}
