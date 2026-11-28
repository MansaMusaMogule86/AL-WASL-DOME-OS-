import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Button } from "@/components/ui/button";
import { signOutAction } from "@/modules/authentication/actions";

export default async function NoAccessPage() {
  const locale = await rootLocale();
  const t = await getTranslations("access");
  const tn = await getTranslations("nav");
  return (
    <div className="grid gap-4">
      <h1 className="text-xl font-semibold">{t("noAccessTitle")}</h1>
      <p className="text-sm text-muted-foreground">{t("noAccessBody")}</p>
      <form action={signOutAction}>
        <input type="hidden" name="locale" value={locale} />
        <Button type="submit" variant="outline">
          {tn("signOut")}
        </Button>
      </form>
    </div>
  );
}
