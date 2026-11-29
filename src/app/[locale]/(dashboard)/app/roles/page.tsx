import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Alert, Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { getRoleMatrix } from "@/modules/administration/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.roles") };
}

/** Read-only permission matrix. System roles are immutable templates (D-035); the database is the authority. */
export default async function RolesPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "staff.read");
  const t = await getTranslations("admin");
  const { roles, permissions } = await getRoleMatrix(actor);
  const name = (o: { nameEn: string; nameAr: string }) => (locale === "ar" ? o.nameAr : o.nameEn);
  const staffRoles = roles.filter((r) => r.isStaff);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("roles.title")} subtitle={t("roles.subtitle")} />
      <Alert tone="info">{t("roles.note")}</Alert>
      <Panel className="overflow-x-auto" data-tour="roles-matrix">
        <Table>
          <THead>
            <TR>
              <TH>{t("roles.permission")}</TH>
              {staffRoles.map((r) => (
                <TH key={r.id} className="text-center">
                  {name(r)} <span className="block text-[10px] normal-case tabular">{t("roles.members", { count: r.members })}</span>
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {permissions.map((p) => (
              <TR key={p.key}>
                <TD>
                  <span className="font-mono text-xs">{p.key}</span>{" "}
                  {p.sensitive ? <Badge tone="warning">{t("roles.sensitive")}</Badge> : null}
                  <span className="block text-xs text-muted-foreground">{locale === "ar" ? p.descAr : p.descEn}</span>
                </TD>
                {staffRoles.map((r) => (
                  <TD key={r.id} className="text-center">
                    {r.grants.includes(p.key) ? <span aria-label={t("roles.granted")}>●</span> : <span className="text-muted-foreground" aria-label={t("roles.notGranted")}>–</span>}
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      </Panel>
    </div>
  );
}
