import { useTranslations } from "next-intl";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { Badge } from "@/components/ui/primitives";
import type { AcademyLogoMode } from "@/modules/academies/logos";

export { AcademyLogo };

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

/** Compatibility wrapper delegating to AcademyLogo. */
export function AcademyAvatar({
  name,
  academyId,
  slug,
  logoMode,
  logoStoragePath,
  color,
  size = "md",
}: {
  name: string;
  academyId?: string;
  slug?: string | null;
  logoMode?: AcademyLogoMode | string | null;
  logoStoragePath?: string | null;
  color: string | null;
  size?: "md" | "lg";
}) {
  return (
    <AcademyLogo
      name={name}
      academyId={academyId}
      slug={slug}
      logoMode={logoMode}
      logoStoragePath={logoStoragePath}
      color={color}
      size={size === "lg" ? "profile" : "table"}
    />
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
