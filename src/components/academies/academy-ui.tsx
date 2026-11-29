import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "success" | "warning" | "danger" | "brand";

const VERIFICATION_TONE: Record<string, Tone> = {
  verified: "success", partially_verified: "warning", conflicting: "danger", unreachable: "neutral", unverified: "neutral",
};
const RELATIONSHIP_TONE: Record<string, Tone> = {
  active_tenant: "success", venue_associated: "brand", seasonal_operator: "warning", prospective: "neutral",
  unverified: "neutral", inactive: "danger",
};
const OUTCOME_TONE: Record<string, Tone> = {
  confirmed: "success", partially_confirmed: "warning", conflicting: "danger", not_found: "danger", unreachable: "neutral",
  not_checked: "neutral",
};

export function VerificationBadge({ value }: { value: string }) {
  const t = useTranslations("academies.verification");
  return <Badge tone={VERIFICATION_TONE[value] ?? "neutral"}>{t(value)}</Badge>;
}

export function RelationshipBadge({ value }: { value: string }) {
  const t = useTranslations("academies.relationship");
  return <Badge tone={RELATIONSHIP_TONE[value] ?? "neutral"}>{t(value)}</Badge>;
}

export function OutcomeBadge({ value }: { value: string }) {
  const t = useTranslations("academies.outcome");
  return <Badge tone={OUTCOME_TONE[value] ?? "neutral"}>{t(value)}</Badge>;
}

/** No academy logos are stored yet: initials on the academy's calendar color (or brand black). */
export function AcademyAvatar({ name, color, size = "md" }: { name: string; color: string | null; size?: "md" | "lg" }) {
  const initials = name
    .replace(/\(.*?\)/g, "")
    .split(/[\s/]+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      dir="ltr"
      style={color ? { backgroundColor: color } : undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-control font-semibold",
        color ? "text-white" : "bg-foreground text-background",
        size === "lg" ? "size-14 text-lg" : "size-10 text-sm",
      )}
    >
      {initials || "?"}
    </span>
  );
}

export function Weekdays({ days }: { days: number[] }) {
  const t = useTranslations("academies.weekday");
  if (days.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {days.map((d) => (
        <span key={d} className="rounded border px-1.5 text-xs">
          {t(String(d))}
        </span>
      ))}
    </span>
  );
}

/** A value that cannot exist yet: shown as "—" with the dependency as an accessible hint, never as 0. */
export function Unavailable({ reason }: { reason: string }) {
  return (
    <span title={reason} className="text-muted-foreground">
      —<span className="sr-only"> {reason}</span>
    </span>
  );
}
