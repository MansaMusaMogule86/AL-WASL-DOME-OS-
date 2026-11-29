import "../globals.css";
import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Providers } from "@/components/providers";
import { directionOf, isLocale, LOCALES } from "@/i18n/config";
import { BUSINESS_TIME_ZONE } from "@/lib/dates";
import { OG_IMAGE, siteUrl } from "@/lib/site";

const latin = Inter({ subsets: ["latin"], variable: "--font-latin", display: "swap" });
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arabic",
  display: "swap",
  // Not preloaded: 4 weights competed with the LCP artwork on phones; unicode-range fetches them only when Arabic text renders.
  preload: false,
});

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  const th = await getTranslations("home");
  const title = t("appName");
  const description = th("subtitle");
  return {
    title: { default: title, template: `%s · ${title}` },
    description,
    robots: { index: false, follow: false },
    metadataBase: siteUrl(),
    applicationName: title,
    icons: {
      icon: [
        { url: "/favicon.ico", sizes: "any" },
        { url: "/branding/icon-192.png", type: "image/png", sizes: "192x192" },
        { url: "/branding/icon-512.png", type: "image/png", sizes: "512x512" },
      ],
      apple: [{ url: "/branding/icon-192.png", type: "image/png", sizes: "192x192" }],
    },
    openGraph: {
      siteName: title,
      title,
      description,
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await rootLocale();
  if (!isLocale(locale)) notFound();
  // Per-request rendering so Next.js can apply the CSP nonce (D-025).
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const messages = await getMessages();
  const dir = directionOf(locale);

  return (
    <html lang={locale} dir={dir} className={`${latin.variable} ${arabic.variable}`} suppressHydrationWarning>
      {/* Browser extensions (e.g. Grammarly) inject attributes on <body> before hydration. */}
      <body className="min-h-dvh" suppressHydrationWarning>
        <NextIntlClientProvider locale={locale} messages={messages} timeZone={BUSINESS_TIME_ZONE}>
          <Providers nonce={nonce} dir={dir}>
            {children}
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
