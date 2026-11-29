import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { AcademyLogo } from "@/components/academies/academy-ui";
import { EmptyState } from "@/components/shared/states";
import { Badge, Input, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { listAllContacts } from "@/modules/academies/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyContacts") };
}

export default async function AcademyContactsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const t = await getTranslations("academies");
  const tn = await getTranslations("nav");
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const contacts = await listAllContacts(actor, q || undefined);

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">{tn("items.academyContacts")}</h1>
      <form method="get" role="search" className="flex max-w-md gap-2">
        <label className="sr-only" htmlFor="contact-q">{t("directory.search")}</label>
        <Input id="contact-q" name="q" type="search" defaultValue={q} placeholder={t("directory.search")} />
        <button type="submit" className="h-9 rounded-control bg-primary px-4 text-sm text-primary-foreground">{t("directory.apply")}</button>
      </form>
      {contacts.length === 0 ? (
        <EmptyState title={t("profile.noContacts")} />
      ) : (
        <Panel className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.fullName")}</TH>
                <TH>{t("columns.academy")}</TH>
                <TH>{t("fields.role")}</TH>
                <TH>{t("columns.phone")}</TH>
                <TH>{t("columns.email")}</TH>
              </TR>
            </THead>
            <TBody>
              {contacts.map((c) => (
                <TR key={c.id}>
                  <TD className="font-medium">
                    {c.fullName} {c.isPrimary ? <Badge tone="brand" className="ms-1">{t("fields.isPrimary")}</Badge> : null}
                  </TD>
                  <TD>
                    <Link href={`/${locale}/app/academies/${c.academyId}?tab=contacts`} className="inline-flex items-center gap-2 hover:underline">
                      <AcademyLogo
                        academyId={c.academyId}
                        slug={c.academySlug}
                        name={c.academyName}
                        color={c.academyColor}
                        logoMode={c.academyLogoMode}
                        logoStoragePath={c.academyLogoStoragePath}
                        size="dropdown"
                        alt={t("branding.logoAlt", { name: c.academyName })}
                      />
                      <span>{c.academyName}</span>
                    </Link>
                  </TD>
                  <TD>{t(`contactRole.${c.role}`)}</TD>
                  <TD dir="ltr" className="text-start">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : "—"}</TD>
                  <TD dir="ltr" className="text-start">{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
