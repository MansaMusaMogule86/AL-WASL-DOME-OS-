import type { ReactNode } from "react";
import { marketingAction } from "@/modules/marketing/server/actions";

export function MarketingForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={marketingAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

/** Fills {name}, {first_name}, {venue} in a template. */
export const fillTemplate = (text: string, v: { name?: string | null; venue: string }) =>
  text.replaceAll("{name}", v.name ?? "").replaceAll("{first_name}", (v.name ?? "").trim().replace(/^DEMO\s+/, "").split(/\s+/)[0] ?? "").replaceAll("{venue}", v.venue);
export const textarea = "min-h-32 w-full rounded-control border border-input bg-background p-2 text-sm";
