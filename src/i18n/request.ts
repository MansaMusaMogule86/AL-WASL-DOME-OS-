import { getRequestConfig } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { BUSINESS_TIME_ZONE } from "@/lib/dates";
import { DEFAULT_LOCALE, isLocale } from "./config";

/**
 * next-intl request config. The locale comes from the `[locale]` root segment
 * via next/root-params. Server Actions and Route Handlers cannot read root
 * params, so they must pass `{ locale }` explicitly to getTranslations().
 */
export default getRequestConfig(async ({ locale: explicit }) => {
  let locale = explicit;
  if (!isLocale(locale)) {
    try {
      locale = await rootLocale();
    } catch {
      locale = undefined;
    }
  }
  const resolved = isLocale(locale) ? locale : DEFAULT_LOCALE;
  return {
    locale: resolved,
    timeZone: BUSINESS_TIME_ZONE,
    messages: (await import(`./messages/${resolved}.json`)).default,
  };
});
