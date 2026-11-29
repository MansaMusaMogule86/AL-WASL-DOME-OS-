import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.security") };
}

const POLICIES = ["mfa", "rls", "audit", "secrets", "session"] as const;

/** Security posture (module 24): the signed-in user's assurance level and the controls enforced by the platform. */
export default async function SecurityPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const t = await getTranslations("admin");
  const aal2 = actor.claims.aal === "aal2";

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("security.title")} subtitle={t("security.subtitle")} />
      <Panel className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t("security.account")}</span>
          <span className="text-sm" dir="ltr">{actor.email ?? "—"}</span>
        </div>
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t("security.role")}</span>
          <span className="text-sm">{locale === "ar" ? actor.organization.roleNameAr : actor.organization.roleNameEn}</span>
        </div>
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t("security.assurance")}</span>
          <span><Badge dot tone={aal2 ? "success" : "warning"}>{aal2 ? t("security.aal2") : t("security.aal1")}</Badge></span>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <Link className="text-sm underline" href={`/${locale}/mfa`}>{t("security.manageMfa")}</Link>
        </div>
      </Panel>
      <Panel className="grid gap-3 p-4" data-tour="security-policies">
        <h2 className="font-medium">{t("security.controls")}</h2>
        <ul className="grid gap-2 text-sm">
          {POLICIES.map((p) => (
            <li key={p} className="flex flex-wrap items-baseline gap-2">
              <Badge tone="success">{t("security.enforced")}</Badge>
              <span className="font-medium">{t(`security.policies.${p}.title`)}</span>
              <span className="text-muted-foreground">{t(`security.policies.${p}.body`)}</span>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
