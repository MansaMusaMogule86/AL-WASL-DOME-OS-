import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyDirectoryTable } from "@/components/academies/academy-directory-table";
import { AcademyLogo, RelationshipBadge, Unavailable, VerificationBadge, Weekdays } from "@/components/academies/academy-ui";
import { EmptyState } from "@/components/shared/states";
import { Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { ACADEMY_CATEGORIES, RELATIONSHIP_STATUSES, VERIFICATION_STATUSES } from "@/modules/academies/constants";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listQuery, SORTS } from "@/modules/academies/schemas";
import { listAcademies, type AcademyRow } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("academies"))("directory.title") };
}

type Search = Record<string, string | string[] | undefined>;

export default async function AcademyDirectoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academies");
  const sp = await searchParams;
  const flat = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const q = listQuery.parse(flat);
  const view = flat.view === "cards" ? "cards" : "table";
  const { rows, total } = await listAcademies(actor, q);
  const pages = Math.max(1, Math.ceil(total / q.pageSize));
  const base = `/${locale}/app/academies`;
  const href = (patch: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...flat, ...patch })) if (v !== undefined && v !== "") p.set(k, String(v));
    return `?${p.toString()}`;
  };
  const exportQuery = new URLSearchParams(
    Object.entries({ q: q.q, relationship: q.relationship, verification: q.verification, category: q.category, archived: q.archived })
      .filter(([, v]) => v) as [string, string][],
  ).toString();
  const name = (a: AcademyRow) => (locale === "ar" && a.nameAr ? a.nameAr : a.nameEn);
  const linkBtn = "inline-flex h-9 items-center whitespace-nowrap rounded-control border px-3 text-xs font-medium hover:bg-muted";

  const contactCell = (a: AcademyRow) =>
    a.primaryContact ? (
      <span className="grid min-w-0">
        <span className="truncate">{a.primaryContact.name}</span>
        {a.primaryContact.phone ? (
          <span className="truncate font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
            {a.primaryContact.phone}
          </span>
        ) : null}
      </span>
    ) : (
      <span className="text-muted-foreground">—</span>
    );

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <div data-tour="academy-directory">
        <PageHeader
          title={t("directory.title")}
          subtitle={t("directory.results", { count: total })}
          actions={
            <>
              <Link className={linkBtn} href={href({ view: view === "cards" ? "table" : "cards" })}>
                {t("directory.view")}: {view === "cards" ? t("directory.viewTable") : t("directory.viewCards")}
              </Link>
              <Link className={linkBtn} href={href({ archived: q.archived === "1" ? "0" : "1", page: 1 })}>
                {q.archived === "1" ? t("directory.showActive") : t("directory.showArchived")}
              </Link>
              {can(actor, "academies.export") ? (
                <a className={linkBtn} href={`/api/v1/academies/export${exportQuery ? `?${exportQuery}` : ""}`} download>
                  {t("directory.export")}
                </a>
              ) : null}
              {can(actor, "academies.manage") ? (
                <Link
                  href={`${base}/new`}
                  className="inline-flex h-9 items-center whitespace-nowrap rounded-control bg-brand px-3.5 text-xs font-semibold text-brand-foreground hover:bg-brand-hover"
                >
                  {t("directory.create")}
                </Link>
              ) : null}
            </>
          }
        />
      </div>

      <form
        method="get"
        data-tour="academy-filters"
        className="grid gap-3 rounded-panel border bg-surface p-3.5 sm:grid-cols-2 lg:grid-cols-6"
        role="search"
      >
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="archived" value={q.archived} />
        <label className="grid gap-1 text-xs font-medium lg:col-span-2">
          {t("directory.search")}
          <Input name="q" defaultValue={q.q ?? ""} type="search" />
        </label>
        {(
          [
            ["relationship", RELATIONSHIP_STATUSES, "relationship", q.relationship],
            ["verification", VERIFICATION_STATUSES, "verification", q.verification],
            ["category", ACADEMY_CATEGORIES, "category", q.category],
          ] as const
        ).map(([field, options, ns, value]) => (
          <label key={field} className="grid gap-1 text-xs font-medium">
            {t(`columns.${field === "category" ? "category" : field}`)}
            <Select name={field} defaultValue={value ?? ""}>
              <option value="">{t("directory.any")}</option>
              {options.map((o) => <option key={o} value={o}>{t(`${ns}.${o}`)}</option>)}
            </Select>
          </label>
        ))}
        <label className="grid gap-1 text-xs font-medium">
          {t("directory.sort")}
          <Select name="sort" defaultValue={q.sort}>
            {SORTS.map((s) => <option key={s} value={s}>{t(`directory.sorts.${s}`)}</option>)}
          </Select>
        </label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-6">
          <button type="submit" className="h-9 rounded-control bg-brand px-4 text-xs font-semibold text-brand-foreground hover:bg-brand-hover">
            {t("directory.apply")}
          </button>
          <Link href={`${base}/directory?view=${view}`} className="inline-flex h-9 items-center rounded-control px-3 text-xs font-medium hover:bg-muted">
            {t("directory.reset")}
          </Link>
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={t("directory.empty")} description={t("directory.emptyHint")} />
      ) : view === "cards" ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {rows.map((a) => (
            <li key={a.id}>
              <Panel className="grid h-full content-start gap-3 p-4">
                <div className="flex items-center gap-3.5">
                  <AcademyLogo
                    academyId={a.id}
                    slug={a.slug}
                    name={name(a)}
                    color={a.color}
                    logoMode={a.logoMode}
                    logoStoragePath={a.logoStoragePath}
                    size="card"
                    alt={t("branding.logoAlt", { name: name(a) })}
                  />
                  <div className="grid min-w-0 gap-1">
                    <Link href={`${base}/${a.id}`} className="truncate text-[15px] font-semibold leading-snug hover:underline">
                      {name(a)}
                    </Link>
                    <span className="truncate text-xs text-muted-foreground">{t(`category.${a.category}`)}</span>
                    <div className="mt-0.5 flex flex-wrap gap-1.5">
                      <RelationshipBadge value={a.relationshipStatus} />
                      <VerificationBadge value={a.verificationStatus} />
                    </div>
                  </div>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
                  <dt className="whitespace-nowrap text-muted-foreground">{t("columns.contract")}</dt>
                  <dd className="whitespace-nowrap">{t("contractNotRecorded")}</dd>
                  <dt className="whitespace-nowrap text-muted-foreground">{t("columns.primaryContact")}</dt>
                  <dd className="min-w-0">{contactCell(a)}</dd>
                  <dt className="whitespace-nowrap text-muted-foreground">{t("columns.phone")}</dt>
                  <dd className="truncate font-mono tabular-nums">{a.phone ? <bdi dir="ltr">{a.phone}</bdi> : "—"}</dd>
                  <dt className="whitespace-nowrap text-muted-foreground">{t("columns.trainingDays")}</dt>
                  <dd><Weekdays days={a.advertisedWeekdays} /></dd>
                  <dt className="whitespace-nowrap text-muted-foreground">{t("columns.outstanding")}</dt>
                  <dd><Unavailable reason={t("pendingFinance")} /></dd>
                </dl>
                <div className="mt-auto flex flex-wrap gap-3 border-t pt-3 text-xs">
                  <Link href={`${base}/${a.id}`} className="font-medium hover:underline">{t("actions.view")}</Link>
                  {a.phone ? <a href={`tel:${a.phone}`} className="text-muted-foreground hover:text-foreground hover:underline">{t("actions.call")}</a> : null}
                  {a.email ? <a href={`mailto:${a.email}`} className="text-muted-foreground hover:text-foreground hover:underline">{t("actions.sendEmail")}</a> : null}
                  {a.website ? <a href={a.website} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground hover:underline">{t("actions.visitWebsite")}</a> : null}
                  {can(actor, "academies.manage") && !a.archivedAt ? (
                    <Link href={`${base}/${a.id}/edit`} className="ms-auto font-medium hover:underline">{t("actions.edit")}</Link>
                  ) : null}
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      ) : (
        <AcademyDirectoryTable
          rows={rows}
          locale={locale}
          canManage={can(actor, "academies.manage")}
          total={total}
        />
      )}

      {pages > 1 ? (
        <nav aria-label={t("directory.page", { page: q.page, pages })} className="flex items-center justify-between text-xs">
          {q.page > 1 ? <Link className={linkBtn} href={href({ page: q.page - 1 })}>{t("directory.previous")}</Link> : <span />}
          <span className="tabular-nums text-muted-foreground">{t("directory.page", { page: q.page, pages })}</span>
          {q.page < pages ? <Link className={linkBtn} href={href({ page: q.page + 1 })}>{t("directory.next")}</Link> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
