import Image from "next/image";
import { useTranslations } from "next-intl";
import { BRANDING } from "@/lib/site";
import { cn } from "@/lib/utils";

export const BRAND_LOGO = BRANDING.logo;

/**
 * Brand identity: crest + "AL WASL DOME" + "SPORTS MANAGEMENT". Kept separate from tenant data
 * (organization name, DEMO badge). The crest keeps its proportions and transparency (object-contain,
 * no effects) and is decorative (alt="") because the brand name is rendered as text next to it.
 * `onDark`: inside the sidebar (uses the theme-aware sidebar tokens).
 */
export function Brand({ collapsed = false, onDark = false, className }: { collapsed?: boolean; onDark?: boolean; className?: string }) {
  const t = useTranslations("brand");
  return (
    <span className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <Image
        src={BRAND_LOGO}
        alt=""
        width={44}
        height={44}
        priority
        className={cn("size-11 shrink-0 object-contain", collapsed && "lg:size-9")}
      />
      <span className={cn("grid min-w-0 leading-tight", collapsed && "lg:sr-only")}>
        <span className={cn("truncate text-[15px] font-bold uppercase tracking-[0.06em]", onDark && "text-sidebar-strong")}>{t("title")}</span>
        <span className={cn("truncate text-[10px] font-semibold uppercase tracking-[0.16em]", onDark ? "text-sidebar-muted" : "text-muted-foreground")}>
          {t("subtitle")}
        </span>
      </span>
    </span>
  );
}
