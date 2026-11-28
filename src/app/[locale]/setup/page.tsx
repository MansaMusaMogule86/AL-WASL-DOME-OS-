import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { Alert } from "@/components/ui/primitives";
import { missingRequiredEnv } from "@/config/env-check";

export async function generateMetadata() {
  return { title: (await getTranslations("setup"))("title") };
}

/**
 * Shown (via proxy.ts) when the server is missing required configuration.
 * Lists missing setting NAMES only in development; production shows a generic message.
 */
export default async function SetupPage() {
  const locale = await rootLocale();
  const t = await getTranslations("setup");
  const missing = missingRequiredEnv();
  const isDev = process.env.NODE_ENV !== "production";

  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-5 px-6 py-12">
      <div className="flex items-center justify-between">
        <span aria-hidden className="h-2 w-12 rounded-full bg-brand" />
        <LanguageSwitch />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
      {missing.length === 0 ? (
        <Alert tone="success">
          {t("allSet")}{" "}
          <Link href={`/${locale}/sign-in`} className="underline underline-offset-4">
            {t("continue")}
          </Link>
        </Alert>
      ) : isDev ? (
        <>
          <p className="text-muted-foreground">{t("devIntro")}</p>
          <Alert tone="warning">
            <span className="block font-medium">{t("missing")}</span>
            <ul className="mt-1 list-disc ps-5 font-mono text-xs" dir="ltr">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Alert>
          <ol className="grid list-decimal gap-2 ps-5 text-sm">
            <li>{t("step1")}</li>
            <li>
              {t("step2")}{" "}
              <code dir="ltr" className="rounded-control bg-muted px-1.5 py-0.5 font-mono text-xs">
                pnpm local:setup
              </code>
            </li>
            <li>
              {t("step3")}{" "}
              <code dir="ltr" className="rounded-control bg-muted px-1.5 py-0.5 font-mono text-xs">
                pnpm dev
              </code>
            </li>
          </ol>
          <p className="text-xs text-muted-foreground">{t("docs")}</p>
        </>
      ) : (
        <p className="text-muted-foreground">{t("prodMessage")}</p>
      )}
    </main>
  );
}
