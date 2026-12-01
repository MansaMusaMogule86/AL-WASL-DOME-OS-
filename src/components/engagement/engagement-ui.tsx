import type { ReactNode } from "react";
import { engagementAction } from "@/modules/engagement/server/actions";

export function EngagementForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={engagementAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

/** wa.me / mailto links: the message opens in the staff member's OWN WhatsApp or email app (no provider involved). */
export const whatsappHref = (phone: string, text: string) => `https://wa.me/${phone.replace(/[^0-9]/g, "")}?text=${encodeURIComponent(text)}`;
export const mailtoHref = (email: string, subject: string | null, body: string) =>
  `mailto:${encodeURIComponent(email)}?${new URLSearchParams({ ...(subject ? { subject } : {}), body }).toString().replace(/\+/g, "%20")}`;

/** Gmail web compose (opens Gmail itself, not the device's default mail app). */
export const gmailComposeHref = (email: string, subject: string | null, body: string) =>
  `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to: email, ...(subject ? { su: subject } : {}), body })}`;

export const linkBtn = "inline-flex h-8 items-center gap-1.5 rounded-control border border-input bg-background px-3 text-xs font-medium hover:bg-muted";
export const fmtWhen = (iso: string, locale: "en" | "ar") =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
