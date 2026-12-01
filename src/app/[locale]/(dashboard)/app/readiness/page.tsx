import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { NAV_SECTIONS } from "@/components/dashboard/nav";
import { Badge, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";

export async function generateMetadata() {
  return { title: (await getTranslations("readiness"))("title") };
}

// shortcut: blocker list mirrors docs/PROJECT_STATUS.md by hand; move to data when a status API exists.
const BLOCKERS = ["b01", "b02", "b03", "b04", "b06", "b07"] as const;
// Roadmap phases (docs/IMPLEMENTATION_ROADMAP.md) and their state — mirrors docs/PROJECT_STATUS.md by hand.
const PHASES = [
  ["00", "done"], ["01", "done"], ["02", "signoff"], ["03", "built"], ["04", "built"], ["05", "notStarted"],
  ["06", "built"], ["07", "partial"], ["08", "built"], ["09", "partial"], ["10", "built"], ["11", "notStarted"],
] as const;
const PHASE_TONE = { done: "success", signoff: "info", built: "info", partial: "warning", notStarted: "neutral" } as const;

/** Owner-only: phase readiness moved out of the sidebar (no phase badges there any more). */
export default async function ReadinessPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  await authorize(locale, "organization.ownership");
  const t = await getTranslations("readiness");
  const tn = await getTranslations("nav");
  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-[28px] font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("body")}</p>
      </div>
      <Panel className="grid gap-3 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold">{t("phasesTitle")}</h2>
          <span className="text-xs text-muted-foreground">{t("phasesSummary", { done: PHASES.filter(([, st]) => st !== "notStarted").length, total: PHASES.length })}</span>
        </div>
        <ul className="grid gap-2 text-sm md:grid-cols-2">
          {PHASES.map(([n, st]) => (
            <li key={n} className="grid gap-0.5 rounded-control border p-2.5">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium"><span className="me-1 font-mono text-xs text-muted-foreground" dir="ltr">{n}</span>{t(`phase${n}.name`)}</span>
                <Badge tone={PHASE_TONE[st]} dot>{t(`phaseState.${st}`)}</Badge>
              </span>
              <span className="text-xs text-muted-foreground">{t(`phase${n}.note`)}</span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel className="grid gap-2 p-4">
        <h2 className="text-base font-semibold">{t("blockers")}</h2>
        <ul className="grid gap-1.5 text-sm">
          {BLOCKERS.map((b) => (
            <li key={b} className="flex items-center gap-2">
              <Badge tone="warning">{tn("notAvailable")}</Badge>
              {t(b)}
            </li>
          ))}
        </ul>
      </Panel>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {NAV_SECTIONS.map((s) => (
          <Panel key={s.key} className="grid content-start gap-2 p-4">
            <h2 className="text-base font-semibold">{tn(`sections.${s.key}`)}</h2>
            <ul className="grid gap-1 text-sm">
              {s.items.map((i) => (
                <li key={i.key} className="flex items-center justify-between gap-2">
                  <span>{tn(`items.${i.key}`)}</span>
                  {i.status === "live" ? <Badge tone="success">{t("live")}</Badge> : <Badge>{t("phase", { phase: i.phase })}</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
    </div>
  );
}
