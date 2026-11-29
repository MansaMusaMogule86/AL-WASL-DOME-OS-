import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { AddContactDialog, AddSourceDialog, ConfirmSubmit } from "@/components/academies/academy-forms";
import { AcademyLogoManager } from "@/components/academies/academy-logo-manager";
import { AcademyLogo, OutcomeBadge, RelationshipBadge, Unavailable, VerificationBadge, Weekdays } from "@/components/academies/academy-ui";
import { DateCell } from "@/components/ui/data-table";
import { Alert, Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { archiveContactAction, setAcademyArchivedAction } from "@/modules/academies/server/actions";
import { academyActivity, getAcademy } from "@/modules/academies/server/queries";
import { cn } from "@/lib/utils";

const TABS = ["overview", "contacts", "contracts", "reservations", "programs", "financials", "communications", "documents", "verification", "activity"] as const;
type Tab = (typeof TABS)[number];
/** Tabs whose data does not exist yet, and what they wait for. */
const PLANNED: Partial<Record<Tab, string>> = {
  contracts: "contracts", reservations: "reservations", financials: "financials", communications: "communications", documents: "documents",
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: (await getTranslations("academies"))("title") + ` · ${(await params).id.slice(0, 8)}` };
}

export default async function AcademyProfilePage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const data = await getAcademy(actor, id);
  if (!data) notFound();
  const { academy: a, contacts, sources } = data;
  const t = await getTranslations("academies");
  const requested = (await searchParams).tab;
  const tab: Tab = (TABS as readonly string[]).includes(requested ?? "") ? (requested as Tab) : "overview";
  const activity = tab === "activity" ? await academyActivity(actor, a.id) : null;
  const canManage = can(actor, "academies.manage");
  const base = `/${locale}/app/academies/${a.id}`;
  const dt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { dateStyle: "medium", timeStyle: "short" });
  const liveContacts = contacts.filter((c) => !c.archivedAt);

  const row = (label: string, value: ReactNode) => (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? "—"}</dd>
    </>
  );

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <AcademyLogo
            academyId={a.id}
            slug={a.slug}
            name={locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}
            color={a.color}
            logoMode={a.logoMode}
            logoStoragePath={a.logoStoragePath}
            size="profile"
            priority
            alt={t("branding.logoAlt", { name: locale === "ar" && a.nameAr ? a.nameAr : a.nameEn })}
          />
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">{locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}</h1>
            <p className="text-sm text-muted-foreground">
              {t(`category.${a.category}`)}
              {a.legalName ? ` · ${a.legalName}` : ""}
            </p>
            <div className="flex flex-wrap gap-1.5">
              <VerificationBadge value={a.verificationStatus} />
              <RelationshipBadge value={a.relationshipStatus} />
              <Badge>{t(`pipeline.${a.pipelineStage}`)}</Badge>
              <Badge>{t("noContract")}</Badge>
              {a.isDemo ? <Badge tone="warning">DEMO</Badge> : null}
            </div>
          </div>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            {!a.archivedAt ? (
              <Link href={`${base}/edit`} className="inline-flex h-8 items-center rounded-control border px-3 text-sm hover:bg-muted">{t("actions.edit")}</Link>
            ) : null}
            <form action={setAcademyArchivedAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="archive" value={a.archivedAt ? "0" : "1"} />
              <ConfirmSubmit
                label={a.archivedAt ? t("actions.restore") : t("actions.archive")}
                confirm={a.archivedAt ? undefined : t("actions.confirmArchive")}
              />
            </form>
          </div>
        ) : null}
      </div>

      {a.archivedAt ? <Alert tone="warning">{t("profile.archivedBanner")}</Alert> : null}

      <nav aria-label={t("title")} className="relative -mx-1 flex gap-1 overflow-x-auto border-b px-1">
        {TABS.map((k) => (
          <Link
            key={k}
            href={k === "overview" ? base : `${base}?tab=${k}`}
            aria-current={tab === k ? "page" : undefined}
            className={cn(
              "whitespace-nowrap border-b-2 px-3 py-2 text-sm",
              tab === k ? "border-brand font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              PLANNED[k] && "opacity-70",
            )}
          >
            {t(`tabs.${k}`)}
          </Link>
        ))}
      </nav>

      {PLANNED[tab] ? (
        <Panel className="p-6 text-sm text-muted-foreground">
          {t("profile.plannedTab", { dependency: t(`profile.dependency.${PLANNED[tab]}`) })}
        </Panel>
      ) : null}

      {tab === "overview" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel className="grid gap-3 p-4">
            <h2 className="font-medium">{t("profile.business")}</h2>
            <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
              {row(t("fields.website"), a.website ? <a href={a.website} target="_blank" rel="noopener noreferrer" className="underline" dir="ltr">{a.website}</a> : null)}
              {row(t("fields.email"), a.email ? <a href={`mailto:${a.email}`} dir="ltr">{a.email}</a> : null)}
              {row(t("fields.phone"), a.phone ? <a href={`tel:${a.phone}`} dir="ltr">{a.phone}</a> : null)}
              {row(t("fields.locationNote"), a.locationNote)}
              {row(t("columns.primaryContact"), a.primaryContact ? `${a.primaryContact.name}${a.primaryContact.phone ? ` · ${a.primaryContact.phone}` : ""}` : null)}
              {row(t("fields.notes"), a.notes)}
            </dl>
          </Panel>
          <Panel className="grid content-start gap-3 p-4">
            <h2 className="font-medium">{t("profile.commercial")}</h2>
            <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
              {row(t("columns.contract"), t("noContract"))}
              {row(t("columns.facilities"), <Unavailable reason={t("pendingBatchB")} />)}
              {row(t("columns.upcoming"), <Unavailable reason={t("pendingBatchB")} />)}
              {row(t("columns.invoiced"), <Unavailable reason={t("pendingFinance")} />)}
              {row(t("columns.collected"), <Unavailable reason={t("pendingFinance")} />)}
              {row(t("columns.outstanding"), <Unavailable reason={t("pendingFinance")} />)}
            </dl>
            <p className="text-xs text-muted-foreground">{t("researchNotice")}</p>
          </Panel>
          {canManage && !a.archivedAt ? (
            <div className="lg:col-span-2">
              <AcademyLogoManager
                academyId={a.id}
                slug={a.slug}
                name={locale === "ar" && a.nameAr ? a.nameAr : a.nameEn}
                color={a.color}
                logoMode={a.logoMode}
                logoStoragePath={a.logoStoragePath}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "programs" || tab === "overview" ? (
        <Panel className="grid gap-3 p-4">
          <h2 className="font-medium">{t("profile.advertised")}</h2>
          <p className="text-xs text-muted-foreground">{t("advertisedNotice")}</p>
          <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
            {row(t("fields.programs"), a.programs.length ? <ul className="list-disc ps-4">{a.programs.map((p) => <li key={p}>{p}</li>)}</ul> : t("profile.noPrograms"))}
            {row(t("fields.weekdays"), <Weekdays days={a.advertisedWeekdays} />)}
            {row(t("fields.hours"), a.advertisedHours)}
            {row(t("fields.ages"), a.advertisedAgeMin != null && a.advertisedAgeMax != null
              ? t("profile.ages", { min: a.advertisedAgeMin, max: a.advertisedAgeMax }) : t("profile.agesUnknown"))}
          </dl>
        </Panel>
      ) : null}

      {tab === "contacts" ? (
        <Panel className="grid gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-medium">{t("tabs.contacts")}</h2>
            {canManage && !a.archivedAt ? <AddContactDialog locale={locale} academyId={a.id} /> : null}
          </div>
          {liveContacts.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("profile.noContacts")}</p>
          ) : (
            <ul className="divide-y text-sm">
              {liveContacts.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="grid">
                    <span className="font-medium">
                      {c.fullName} {c.isPrimary ? <Badge tone="brand" className="ms-1">{t("fields.isPrimary")}</Badge> : null}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t(`contactRole.${c.role}`)}
                      {c.phone ? <> · <span dir="ltr">{c.phone}</span></> : null}
                      {c.email ? <> · <span dir="ltr">{c.email}</span></> : null}
                    </span>
                  </span>
                  {canManage ? (
                    <form action={archiveContactAction}>
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="academyId" value={a.id} />
                      <ConfirmSubmit label={t("actions.removeContact")} confirm={t("actions.removeContact") + "?"} />
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {tab === "verification" ? (
        <Panel className="grid gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[18px] font-semibold tracking-tight">{t("tabs.verification")}</h2>
            {canManage && !a.archivedAt ? <AddSourceDialog locale={locale} academyId={a.id} /> : null}
          </div>
          {sources.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("profile.noSources")}</p>
          ) : (
            <ul className="grid gap-3">
              {sources.map((s) => (
                <li key={s.id} className="grid gap-1.5 rounded-control border bg-surface p-3 text-sm">
                  <span className="flex flex-wrap items-center gap-2">
                    <OutcomeBadge value={s.outcome} />
                    <span className="font-medium">{t(`sourceType.${s.sourceType}`)}</span>
                    {s.checkedOn ? <DateCell value={s.checkedOn} locale={locale} /> : null}
                  </span>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="truncate text-xs underline" dir="ltr">{s.url}</a>
                  ) : null}
                  <p className="text-muted-foreground">{s.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      ) : null}

      {tab === "activity" ? (
        <Panel className="grid gap-3 p-4">
          <h2 className="font-medium">{t("tabs.activity")}</h2>
          {activity === null ? (
            <p className="text-sm text-muted-foreground">{t("overview.activityNeedsAudit")}</p>
          ) : activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("overview.noActivity")}</p>
          ) : (
            <ol className="grid gap-2 text-sm">
              {activity.map((e) => (
                <li key={e.id} className="flex flex-wrap justify-between gap-2 border-b pb-2">
                  <span className="font-mono text-xs" dir="ltr">{e.action}</span>
                  <span className="text-xs text-muted-foreground">
                    {dt(e.at)} · {e.actorType}
                    {e.reason ? ` · ${e.reason}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
