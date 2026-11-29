import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyLogo, RelationshipBadge, VerificationBadge } from "@/components/academies/academy-ui";
import { Alert, Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { PIPELINE_STAGES, VERIFICATION_STATUSES } from "@/modules/academies/constants";
import { academyActivity, academyOverview, listAcademySummaries } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("academies"))("title") };
}

/** Figures that need contracts / bookings (batch B) or finance (Phase 04): "—", never 0. */
const UNAVAILABLE = [
  ["activeContracts", "pendingBatchB"], ["expiringContracts", "pendingBatchB"], ["contractedRevenue", "pendingBatchB"],
  ["collectedRevenue", "pendingFinance"], ["outstanding", "pendingFinance"], ["reservedHours", "pendingBatchB"],
  ["occupancy", "pendingBatchB"], ["upcomingSessions", "pendingBatchB"], ["revenueByAcademy", "pendingFinance"],
  ["revenuePerHour", "pendingFinance"], ["renewals", "pendingBatchB"],
] as const;

export default async function AcademyOverviewPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academies");
  const [o, activity, summaries] = await Promise.all([
    academyOverview(actor),
    academyActivity(actor, undefined, 10),
    listAcademySummaries(actor, 12),
  ]);
  const num = (n: number) => new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-AE").format(n);
  const r = o.byRelationship;
  const tiles = [
    ["total", o.total],
    ["activeTenants", o.activeVerified],
    ["venueAssociated", r.venue_associated ?? 0],
    ["prospective", (r.prospective ?? 0) + (r.unverified ?? 0)],
    ["seasonal", r.seasonal_operator ?? 0],
  ] as const;

  return (
    <div className="mx-auto grid max-w-7xl gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Link href={`/${locale}/app/academies/directory`} className="inline-flex h-9 items-center rounded-control border px-4 text-sm font-medium hover:bg-muted">
            {t("directory.title")}
          </Link>
          {can(actor, "academies.manage") ? (
            <Link href={`/${locale}/app/academies/new`} className="inline-flex h-9 items-center rounded-control bg-brand px-4 text-sm font-medium text-brand-foreground hover:brightness-95">
              {t("directory.create")}
            </Link>
          ) : null}
        </div>
      </div>

      {o.demo ? (
        <Alert tone="warning">
          <strong className="block font-medium">{t("demoTitle")}</strong>
          {t("demoBody")}
        </Alert>
      ) : null}
      <Alert>{t("researchNotice")}</Alert>

      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label={t("overview.kpis")}>
        {tiles.map(([key, value]) => (
          <div key={key} className="relative grid gap-1 overflow-hidden rounded-panel border bg-surface-raised p-4">
            <span aria-hidden className="absolute inset-y-0 start-0 w-1 bg-brand" />
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(`overview.${key}`)}</dt>
            <dd className="text-2xl font-semibold tabular">{num(value)}</dd>
            <p className="text-xs text-muted-foreground">{t(`overview.${key}Hint`)}</p>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel aria-labelledby="ver-heading" className="grid content-start gap-3 p-4">
          <h2 id="ver-heading" className="font-medium">{t("overview.verification")}</h2>
          <ul className="grid gap-2 text-sm">
            {VERIFICATION_STATUSES.map((v) => (
              <li key={v} className="flex justify-between gap-2">
                <Link href={`/${locale}/app/academies/directory?verification=${v}`} className="hover:underline">{t(`verification.${v}`)}</Link>
                <span className="tabular text-muted-foreground">{num(o.byVerification[v] ?? 0)}</span>
              </li>
            ))}
          </ul>
          <p className="border-t pt-2 text-xs text-muted-foreground">
            {t("overview.contacts")}: <span className="tabular">{num(o.contacts)}</span> · {t("overview.sources")}:{" "}
            <span className="tabular">{num(o.sources)}</span> · {t("overview.archived")}: <span className="tabular">{num(o.archived)}</span>
          </p>
        </Panel>

        <Panel aria-labelledby="pipe-heading" className="grid content-start gap-3 p-4">
          <h2 id="pipe-heading" className="font-medium">{t("overview.pipeline")}</h2>
          <ol className="grid gap-1.5 text-sm">
            {PIPELINE_STAGES.map((s) => {
              const n = o.byPipeline[s] ?? 0;
              const pct = o.total ? Math.round((n / o.total) * 100) : 0;
              return (
                <li key={s} className="grid gap-0.5">
                  <span className="flex justify-between">
                    <span>{t(`pipeline.${s}`)}</span>
                    <span className="tabular text-muted-foreground">{num(n)}</span>
                  </span>
                  <span aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </span>
                </li>
              );
            })}
          </ol>
        </Panel>

        <Panel aria-labelledby="act-heading" className="grid content-start gap-3 p-4">
          <h2 id="act-heading" className="font-medium">{t("overview.activity")}</h2>
          {activity === null ? (
            <p className="text-sm text-muted-foreground">{t("overview.activityNeedsAudit")}</p>
          ) : activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("overview.noActivity")}</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {activity.map((a) => (
                <li key={a.id} className="grid">
                  <span className="font-mono text-xs" dir="ltr">{a.action}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(new Date(a.at), locale, undefined, { dateStyle: "medium", timeStyle: "short" })}
                    {a.reason ? ` · ${a.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {summaries.length > 0 ? (
        <Panel aria-labelledby="dir-widget-heading" className="grid gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="dir-widget-heading" className="font-medium">{t("overview.directoryWidget")}</h2>
            <Link href={`/${locale}/app/academies/directory`} className="text-sm font-medium hover:underline">
              {t("directory.title")}
            </Link>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {summaries.map((a) => {
              const displayName = locale === "ar" && a.nameAr ? a.nameAr : a.nameEn;
              return (
                <li key={a.id}>
                  <Link
                    href={`/${locale}/app/academies/${a.id}`}
                    className="flex items-center gap-3 rounded-control border bg-surface p-2.5 transition-colors hover:bg-muted/60"
                  >
                    <AcademyLogo
                      academyId={a.id}
                      slug={a.slug}
                      name={displayName}
                      color={a.color}
                      logoMode={a.logoMode}
                      logoStoragePath={a.logoStoragePath}
                      size="widget"
                      alt={t("branding.logoAlt", { name: displayName })}
                    />
                    <span className="grid min-w-0 gap-1">
                      <span className="truncate text-sm font-medium">{displayName}</span>
                      <span className="flex flex-wrap gap-1">
                        <VerificationBadge value={a.verificationStatus} />
                        <RelationshipBadge value={a.relationshipStatus} />
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}

      <Panel aria-labelledby="na-heading" className="grid gap-3 p-4">
        <div className="grid gap-0.5">
          <h2 id="na-heading" className="font-medium">{t("overview.unavailableTitle")}</h2>
          <p className="text-sm text-muted-foreground">{t("overview.unavailableBody")}</p>
        </div>
        <dl className="grid gap-px overflow-hidden rounded-panel border bg-border sm:grid-cols-2 lg:grid-cols-4">
          {UNAVAILABLE.map(([key, dep]) => (
            <div key={key} className="grid gap-0.5 bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{t(`overview.metrics.${key}`)}</dt>
              <dd className="grid gap-0.5">
                <span className="text-lg font-semibold text-muted-foreground">—</span>
                <Badge tone="neutral" className="w-fit text-[10px]">{t(dep)}</Badge>
              </dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
