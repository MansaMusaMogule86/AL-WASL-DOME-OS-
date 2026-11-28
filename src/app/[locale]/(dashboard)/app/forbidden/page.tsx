import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { ErrorState } from "@/components/shared/states";
import { isLocale } from "@/i18n/config";
import { requireStaff } from "@/lib/auth/actor";

export default async function ForbiddenPage() {
  const raw = await rootLocale();
  await requireStaff(isLocale(raw) ? raw : "en");
  const t = await getTranslations("access");
  return (
    <div className="mx-auto max-w-xl">
      <ErrorState title={t("forbiddenTitle")} description={t("forbiddenBody")} />
    </div>
  );
}
