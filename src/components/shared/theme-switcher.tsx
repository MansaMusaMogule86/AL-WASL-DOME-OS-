"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const MODES = [
  ["light", SunIcon],
  ["dark", MoonIcon],
  ["system", MonitorIcon],
] as const;

const noop = () => () => {};
/** true only after hydration: the stored theme is unknown on the server, so nothing is marked selected there. */
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * Light / Dark / System. next-themes persists the choice (localStorage), follows the OS in System mode and
 * applies the class before paint (CSP-nonced script), so there is no flash and no reload.
 */
export function ThemeSwitcher({ size = "sm", className }: { size?: "sm" | "lg"; className?: string }) {
  const t = useTranslations("nav");
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  return (
    <div
      role="radiogroup"
      aria-label={t("theme")}
      className={cn("inline-flex items-center gap-0.5 rounded-control border p-0.5", className)}
    >
      {MODES.map(([mode, Icon]) => {
        const selected = mounted && theme === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={t(mode)}
            title={t(mode)}
            data-theme-option={mode}
            onClick={() => setTheme(mode)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-[4px] text-muted-foreground hover:text-foreground",
              size === "lg" ? "h-9 px-3 text-sm" : "size-9 sm:size-7",
              selected && "bg-brand text-brand-foreground hover:text-brand-foreground",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {size === "lg" ? <span>{t(mode)}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
