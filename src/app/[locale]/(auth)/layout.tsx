import type { ReactNode } from "react";
import { LanguageSwitch } from "@/components/shared/language-switch";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="flex items-center justify-between px-6 py-4">
        <span aria-hidden className="h-2 w-10 rounded-full bg-brand" />
        <LanguageSwitch />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 pt-[8vh] pb-16">
        <div className="w-full max-w-sm rounded-panel border bg-surface-raised p-6 shadow-sm">{children}</div>
      </main>
    </div>
  );
}
