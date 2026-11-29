import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Brand } from "@/components/shared/brand";
import { LanguageSwitch } from "@/components/shared/language-switch";
import { OG_IMAGE } from "@/lib/site";

// Sign-in, MFA, password recovery and invitation pages share the brand and the link preview.
export const metadata: Metadata = { openGraph: { images: [OG_IMAGE] }, twitter: { card: "summary_large_image", images: [OG_IMAGE.url] } };

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="flex items-center justify-between px-4 py-3 sm:px-6">
        <Brand />
        <LanguageSwitch />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pt-[8vh] pb-16">
        <div className="w-full max-w-sm rounded-panel border bg-surface-raised p-6 shadow-sm">{children}</div>
      </main>
    </div>
  );
}
