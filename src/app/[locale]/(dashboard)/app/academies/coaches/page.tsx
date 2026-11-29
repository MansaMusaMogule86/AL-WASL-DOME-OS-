import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyName, OpsNotice, one, type Search } from "@/components/academies/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { Alert, Badge, Field, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { PEOPLE_ROLES } from "@/modules/academies/operations";
import { addPersonAction, setPersonActiveAction } from "@/modules/academies/server/operations-actions";
import { listPeople } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyCoaches") };
}

/** Coaches & representatives = academy_contacts with those roles. External people: never CRM users (spec 13). */
export default async function CoachesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academyOps");
  const ta = await getTranslations("academies");
  const tn = await getTranslations("nav");
  const sp = await searchParams;
  const state = one(sp.state) === "inactive" ? "inactive" : "active";
  const role = (PEOPLE_ROLES as readonly string[]).includes(one(sp.role)) ? one(sp.role) : "";
  const q = one(sp.q).trim().slice(0, 100);
  const canManage = can(actor, "academies.manage");
  const [people, academies] = await Promise.all([
    listPeople(actor, { state, role: role || undefined, q: q || undefined }),
    canManage ? listAcademySummaries(actor, 200) : Promise.resolve([]),
  ]);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={tn("items.academyCoaches")} subtitle={t("coaches.subtitle")} />
      <OpsNotice sp={sp} />
      <Alert tone="info">{t("coaches.noAccess")}</Alert>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs font-medium">{t("fields.search")}<Input name="q" type="search" defaultValue={q} className="w-52" /></label>
          <label className="grid gap-1 text-xs font-medium">{t("fields.role")}
            <Select name="role" defaultValue={role} className="w-40">
              <option value="">{t("filters.allRoles")}</option>
              {PEOPLE_ROLES.map((r) => <option key={r} value={r}>{ta(`contactRole.${r}`)}</option>)}
            </Select>
          </label>
          <label className="grid gap-1 text-xs font-medium">{t("fields.state")}
            <Select name="state" defaultValue={state} className="w-36">
              <option value="active">{t("coaches.active")}</option>
              <option value="inactive">{t("coaches.inactive")}</option>
            </Select>
          </label>
          <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("filters.apply")}</button>
        </form>
      </div>

      {canManage ? (
        <details className="rounded-panel border bg-surface-raised" open={one(sp.new) === "1"}>
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">{t("coaches.add")}</summary>
          <form action={addPersonAction} className="grid gap-4 border-t p-4 sm:grid-cols-2" data-testid="person-form">
            <input type="hidden" name="locale" value={locale} />
            <Field label={t("fields.academy")} htmlFor="p-academy">
              <Select id="p-academy" name="academyId" required defaultValue="">
                <option value="" disabled>{t("fields.chooseAcademy")}</option>
                {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
              </Select>
            </Field>
            <Field label={t("fields.role")} htmlFor="p-role">
              <Select id="p-role" name="role" defaultValue="coach">
                {PEOPLE_ROLES.map((r) => <option key={r} value={r}>{ta(`contactRole.${r}`)}</option>)}
              </Select>
            </Field>
            <Field label={t("fields.fullName")} htmlFor="p-name"><Input id="p-name" name="fullName" required minLength={2} maxLength={160} /></Field>
            <Field label={t("fields.phone")} htmlFor="p-phone" hint={t("coaches.contactHint")}><Input id="p-phone" name="phone" type="tel" dir="ltr" pattern="^\+[1-9][0-9]{6,14}$" placeholder="+9715XXXXXXXX" /></Field>
            <Field label={t("fields.email")} htmlFor="p-email"><Input id="p-email" name="email" type="email" dir="ltr" /></Field>
            <Field label={t("fields.notes")} htmlFor="p-notes"><Input id="p-notes" name="notes" maxLength={2000} /></Field>
            <div className="sm:col-span-2">
              <button type="submit" className="h-10 rounded-control bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand-hover">{t("coaches.save")}</button>
            </div>
          </form>
        </details>
      ) : null}

      {people.length === 0 ? (
        <EmptyState title={state === "active" ? t("coaches.empty") : t("coaches.emptyInactive")} />
      ) : (
        <Panel className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.fullName")}</TH>
                <TH>{t("fields.role")}</TH>
                <TH>{t("fields.academy")}</TH>
                <TH>{t("fields.phone")}</TH>
                <TH>{t("fields.email")}</TH>
                <TH>{t("fields.access")}</TH>
                {canManage ? <TH /> : null}
              </TR>
            </THead>
            <TBody>
              {people.map((p) => (
                <TR key={p.id}>
                  <TD className="font-medium">{p.fullName}{p.isPrimary ? <Badge tone="brand" className="ms-2">{ta("fields.isPrimary")}</Badge> : null}</TD>
                  <TD>{ta(`contactRole.${p.role}`)}</TD>
                  <TD className="max-w-60"><AcademyName academy={p.academy} locale={locale} /></TD>
                  <TD dir="ltr" className="text-start">{p.phone ? <a href={`tel:${p.phone}`} className="hover:underline">{p.phone}</a> : "—"}</TD>
                  <TD dir="ltr" className="text-start">{p.email ? <a href={`mailto:${p.email}`} className="hover:underline">{p.email}</a> : "—"}</TD>
                  <TD><Badge>{t("coaches.externalContact")}</Badge></TD>
                  {canManage ? (
                    <TD className="text-end">
                      <form action={setPersonActiveAction}>
                        <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} />
                        <button type="submit" className="text-xs hover:underline">{p.active ? t("coaches.deactivate") : t("coaches.reactivate")}</button>
                      </form>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
      <p className="text-xs text-muted-foreground">
        {t("coaches.allContacts")} <Link className="underline" href={`/${locale}/app/academies/contacts`}>{tn("items.academyContacts")}</Link>
      </p>
    </div>
  );
}
