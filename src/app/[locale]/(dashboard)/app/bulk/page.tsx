import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BulkForm } from "@/components/bookings/bulk-form";
import { Alert, PageHeader, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.bulk") };
}

/** Bulk bookings (implementation module 06): reviewed batch → dry run → explicit commit. */
export default async function BulkPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "bookings.read");
  const t = await getTranslations("bookingOps");
  const resources = await listResources(actor);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={t("bulk.title")} subtitle={t("bulk.subtitle")} />
      {can(actor, "bookings.create") ? (
        <Panel className="p-4">
          <BulkForm locale={locale} codes={resources.filter((r) => r.status === "active").map((r) => r.code)} />
        </Panel>
      ) : (
        <Alert tone="info">{t("bulk.noPermission")}</Alert>
      )}
      <p className="text-xs text-muted-foreground">{t("bulk.note")}</p>
    </div>
  );
}
