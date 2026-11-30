import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Badge, Field, Input, Select, type StatusTone } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { sportsAction } from "@/modules/sports/server/actions";
import type { ResourceOption } from "@/modules/sports/server/queries";

/** Shared server-rendered pieces for the Sports & events pages (D-050). */

export function SportsForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={sportsAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

const TONES: Record<string, StatusTone> = {
  open: "success", closed: "warning", cancelled: "danger", completed: "neutral", draft: "neutral", published: "success",
  in_progress: "info", registered: "success", waitlisted: "warning", checked_in: "info", no_show: "danger",
  withdrawn: "neutral", issued: "success", void: "danger", confirmed: "success", active: "success", archived: "neutral",
  pending: "neutral", scheduled: "info", not_collected: "warning", complimentary: "neutral",
};

export function SportsStatus({ value }: { value: string }) {
  const t = useTranslations("sports.status");
  return <Badge dot tone={TONES[value] ?? "neutral"}>{t.has(value) ? t(value) : value}</Badge>;
}

export function ResourceSelect({ resources, locale, id, name = "resourceId", label }: {
  resources: ResourceOption[]; locale: "en" | "ar"; id: string; name?: string; label: string;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} name={name} required>
        {resources.map((r) => (
          <option key={r.id} value={r.id}>{locale === "ar" ? r.nameAr : r.nameEn}</option>
        ))}
      </Select>
    </Field>
  );
}

export function TextField({ id, label, name, required, type = "text", hint, defaultValue, className, ...rest }: {
  id: string; label: string; name: string; required?: boolean; type?: string; hint?: string; defaultValue?: string | number;
  className?: string; min?: number; max?: number; step?: number | string; placeholder?: string; maxLength?: number; dir?: "ltr" | "rtl";
  inputMode?: "decimal" | "numeric" | "text" | "tel" | "email";
}) {
  return (
    <div className={className}>
      <Field label={label} htmlFor={id} hint={hint}>
        <Input id={id} name={name} type={type} required={required} defaultValue={defaultValue} {...rest} />
      </Field>
    </div>
  );
}

export function EnumSelect({ id, label, name, values, ns, defaultValue }: {
  id: string; label: string; name: string; values: readonly string[]; ns: string; defaultValue?: string;
}) {
  const t = useTranslations(ns);
  return (
    <Field label={label} htmlFor={id}>
      <Select id={id} name={name} defaultValue={defaultValue}>
        {values.map((v) => <option key={v} value={v}>{t(v)}</option>)}
      </Select>
    </Field>
  );
}

export const formGrid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";
export const submitBtn = "inline-flex h-9 items-center justify-center rounded-control bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-hover";
export const smallBtn = "inline-flex h-8 items-center rounded-control border border-input bg-background px-3 text-xs font-medium hover:bg-muted";
export const dangerBtn = "inline-flex h-8 items-center rounded-control bg-danger px-3 text-xs font-medium text-danger-foreground hover:opacity-90";

export function Tabs({ items, current }: { items: { href: string; label: string; key: string }[]; current: string }) {
  return (
    <nav className="flex w-fit items-center gap-1 rounded-control bg-muted p-1" aria-label="tabs">
      {items.map((i) => (
        <a key={i.key} href={i.href} aria-current={current === i.key ? "page" : undefined}
           className={cn("rounded-control px-3 py-1 text-sm", current === i.key ? "bg-surface-raised font-medium shadow-card" : "text-muted-foreground hover:text-foreground")}>
          {i.label}
        </a>
      ))}
    </nav>
  );
}

export const dateOf = (iso: string, locale: "en" | "ar") =>
  formatDateTime(new Date(iso), locale, undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const timeOf = (iso: string, locale: "en" | "ar") =>
  formatDateTime(new Date(iso), locale, undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
export function WhenCell({ start, end, locale }: { start: string; end: string; locale: "en" | "ar" }) {
  return <span className="whitespace-nowrap tabular-nums" dir="ltr">{dateOf(start, locale)} · {timeOf(start, locale)}–{timeOf(end, locale)}</span>;
}
