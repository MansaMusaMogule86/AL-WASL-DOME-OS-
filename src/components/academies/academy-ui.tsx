import { useTranslations } from "next-intl";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { StatusBadge, type StatusTone } from "@/components/ui/primitives";
import type { AcademyLogoMode } from "@/modules/academies/logos";

export { AcademyLogo };

const VERIFICATION_TONE: Record<string, StatusTone> = {
  verified: "success",
  partially_verified: "warning",
  conflicting: "danger",
  unreachable: "neutral",
  unverified: "neutral",
};

const RELATIONSHIP_TONE: Record<string, StatusTone> = {
  active_tenant: "success",
  venue_associated: "info",
  seasonal_operator: "warning",
  prospective: "neutral",
  unverified: "neutral",
  inactive: "danger",
};

const OUTCOME_TONE: Record<string, StatusTone> = {
  confirmed: "success",
  partially_confirmed: "warning",
  conflicting: "danger",
  not_found: "danger",
  unreachable: "neutral",
  not_checked: "neutral",
};

export function VerificationBadge({ value }: { value: string }) {
  const t = useTranslations("academies");
  return (
    <StatusBadge
      tone={VERIFICATION_TONE[value] ?? "neutral"}
      dot
      title={t(`verification.${value}`)}
    >
      {t(`verificationShort.${value}`)}
    </StatusBadge>
  );
}

export function RelationshipBadge({ value }: { value: string }) {
  const t = useTranslations("academies");
  return (
    <StatusBadge
      tone={RELATIONSHIP_TONE[value] ?? "neutral"}
      dot
      title={t(`relationship.${value}`)}
    >
      {t(`relationshipShort.${value}`)}
    </StatusBadge>
  );
}

export function OutcomeBadge({ value }: { value: string }) {
  const t = useTranslations("academies.outcome");
  return (
    <StatusBadge tone={OUTCOME_TONE[value] ?? "neutral"} dot>
      {t(value)}
    </StatusBadge>
  );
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
  if (days.length === 0) return <span className="whitespace-nowrap text-muted-foreground">—</span>;
  return (
    <span className="inline-flex flex-nowrap items-center gap-1 whitespace-nowrap">
      {days.map((d) => (
        <span
          key={d}
          className="inline-flex h-5 items-center rounded border border-border/80 bg-surface px-1.5 text-[11px] font-medium leading-none text-foreground"
        >
          {t(String(d))}
        </span>
      ))}
    </span>
  );
}

/** A value that cannot exist yet: shown as "—" with the dependency as an accessible hint, never as 0. */
export function Unavailable({ reason }: { reason: string }) {
  return (
    <span title={reason} className="whitespace-nowrap tabular-nums text-muted-foreground">
      —<span className="sr-only"> {reason}</span>
    </span>
  );
}
