"use client";

import { MessageSquarePlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { IntelligenceChat } from "./chat";

type Conv = { id: string; title: string; updatedAt: string };

async function loadConversations(): Promise<Conv[] | null> {
  const r = await fetch("/api/v1/intelligence/conversations", { cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as { conversations: Conv[] }).conversations : null;
}

/** Full-page Al Wasl Intelligence: history of the staff member's own conversations + the chat. */
export function IntelligenceWorkspace({ locale, suggestions }: { locale: "en" | "ar"; suggestions: string[] }) {
  const t = useTranslations("intelligence");
  const [list, setList] = useState<Conv[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [view, setView] = useState(0);

  const refresh = useCallback(() => {
    void loadConversations().then((l) => { if (l) setList(l); });
  }, []);
  useEffect(() => {
    let live = true;
    void loadConversations().then((l) => { if (live && l) setList(l); });
    return () => { live = false; };
  }, []);

  const fmt = new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-AE", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dubai", numberingSystem: "latn" });
  return (
    <div className="grid min-h-[70vh] gap-4 lg:grid-cols-[16rem_1fr]">
      <aside className="grid content-start gap-2 rounded-panel border bg-surface p-3">
        <Button type="button" variant="brand" size="sm" onClick={() => { setActive(null); setView((k) => k + 1); }} data-testid="ai-new">
          <MessageSquarePlusIcon className="size-4" aria-hidden />{t("newChat")}
        </Button>
        <span className="mt-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("history")}</span>
        {list.length === 0 ? <p className="text-xs text-muted-foreground">{t("noHistory")}</p> : (
          <ul className="grid max-h-[60vh] gap-0.5 overflow-y-auto">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => { setActive(c.id); setView((k) => k + 1); }}
                  className={cn("grid w-full rounded-control px-2 py-1.5 text-start text-xs hover:bg-muted", active === c.id && "bg-muted font-semibold")}>
                  <span className="truncate" dir="auto">{c.title}</span>
                  <span className="text-[10px] text-muted-foreground">{fmt.format(new Date(c.updatedAt))}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className="flex min-h-[70vh] flex-col rounded-panel border bg-background p-4">
        <IntelligenceChat key={view} locale={locale} conversationId={active} suggestions={suggestions}
          onConversation={(id) => { setActive(id); refresh(); }} />
      </section>
    </div>
  );
}
