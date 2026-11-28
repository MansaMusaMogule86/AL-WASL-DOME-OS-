import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("overview"))("title") };
}

export default async function OverviewPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "dashboard.access");
  const t = await getTranslations("overview");
  const org = actor.organization;
  return (
    <div className="mx-auto grid max-w-5xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("welcome", { name: actor.email ?? "" })}</p>
      </div>
      <dl className="grid gap-px overflow-hidden rounded-panel border bg-border sm:grid-cols-3">
        {[
          [t("organization"), locale === "ar" ? org.displayNameAr : org.displayNameEn],
          [t("role"), locale === "ar" ? org.roleNameAr : org.roleNameEn],
          [t("mfa"), <Badge key="mfa" tone="success">{t("mfaOn")}</Badge>],
        ].map(([label, value], i) => (
          <div key={i} className="grid gap-1 bg-surface-raised p-4">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
            <dd className="text-sm font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <Panel className="grid gap-1 p-4">
        <h2 className="font-medium">{t("phaseTitle")}</h2>
        <p className="text-sm text-muted-foreground">{t("phaseBody")}</p>
      </Panel>
    </div>
  );
}
