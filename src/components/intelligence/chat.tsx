"use client";

import { AlertTriangleIcon, CheckIcon, Loader2Icon, SendHorizontalIcon, SparklesIcon, WrenchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** D-062 client: chat with Al Wasl Intelligence; every change it prepares appears as a card to Confirm / Reject. */
interface Change { field: string; from?: string | null; to: string | null }
export interface Proposal {
  id: string; tool: string; status: string; error: string | null; expiresAt: string;
  summary: { title: string; target?: string; changes: Change[]; warnings: string[] };
  result: { message: string; path?: string } | null;
}
type Item =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string; model?: string | null }
  | { kind: "tools"; names: string[] }
  | { kind: "proposals"; ids: string[] }
  | { kind: "error"; text: string };

const SAFE_PATH = /^\/?app(\/[A-Za-z0-9_\-./?=&%]*)?$/;

/** Minimal, safe markdown: paragraphs, lists, tables, **bold**, `code`, [label](app/…) links. No raw HTML. */
function inline(text: string, locale: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) out.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={k++} className="rounded bg-muted px-1 text-[0.9em]">{tok.slice(1, -1)}</code>);
    else {
      const [, label = "", href = ""] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok) ?? [];
      out.push(SAFE_PATH.test(href)
        ? <Link key={k++} href={`/${locale}/${href.replace(/^\//, "")}`} className="font-medium text-ring underline underline-offset-2">{label}</Link>
        : <Fragment key={k++}>{label}</Fragment>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, locale }: { text: string; locale: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) {
        const cells = lines[i]!.trim().slice(1, -1).split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={k++} className="overflow-x-auto">
          <table className="w-full border-collapse text-[0.95em]">
            {head ? <thead><tr>{head.map((c, j) => <th key={j} className="border-b px-2 py-1 text-start font-semibold">{inline(c, locale)}</th>)}</tr></thead> : null}
            <tbody>{body.map((r, j) => <tr key={j} className="border-b last:border-0">{r.map((c, n) => <td key={n} className="px-2 py-1 align-top">{inline(c, locale)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!)) items.push(lines[i++]!.replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
      const L = ordered ? "ol" : "ul";
      blocks.push(<L key={k++} className={cn("grid gap-0.5 ps-5", ordered ? "list-decimal" : "list-disc")}>{items.map((t, j) => <li key={j}>{inline(t, locale)}</li>)}</L>);
      continue;
    }
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) { blocks.push(<p key={k++} className="font-semibold">{inline(h[1]!, locale)}</p>); i++; continue; }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^\s*(\||[-*•]\s|\d+[.)]\s|#{1,4}\s)/.test(lines[i]!)) para.push(lines[i++]!);
    blocks.push(<p key={k++}>{inline(para.join(" "), locale)}</p>);
  }
  return <div className="grid gap-2 leading-relaxed">{blocks}</div>;
}

async function api<T>(url: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; code: string; title: string }> {
  try {
    const res = await fetch(url, body === undefined ? { cache: "no-store" } : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, code: String(data.code ?? "INTERNAL"), title: String(data.title ?? "") };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, code: "NETWORK", title: "" };
  }
}

function ProposalCard({ p, locale, onDecide, busy }: { p: Proposal; locale: string; busy: boolean; onDecide: (id: string, d: "confirm" | "reject") => void }) {
  const t = useTranslations("intelligence");
  const label = (k: string) => (t.has(`fields.${k}`) ? t(`fields.${k}`) : k.replace(/_/g, " "));
  const title = t.has(`actions.${p.tool}`) ? t(`actions.${p.tool}`) : p.summary.title;
  const tone = { pending: "border-brand/60", confirmed: "border-success/60", rejected: "opacity-70", failed: "border-danger/60", expired: "opacity-70" }[p.status] ?? "";
  return (
    <div className={cn("grid gap-2 rounded-control border-2 bg-surface p-3 text-xs", tone)} data-testid="ai-proposal">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid min-w-0">
          <span className="font-semibold">{title}</span>
          {p.summary.target ? <span className="truncate text-muted-foreground" dir="auto">{p.summary.target}</span> : null}
        </div>
        <span className="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">{t(`status.${p.status}`)}</span>
      </div>
      <dl className="grid gap-1 border-t pt-2">
        {p.summary.changes.map((c, j) => (
          <div key={j} className="grid grid-cols-[minmax(0,7rem)_1fr] gap-2">
            <dt className="truncate text-muted-foreground">{label(c.field)}</dt>
            <dd className="min-w-0 break-words" dir="auto">
              {c.from !== undefined ? <><span className="text-muted-foreground line-through">{c.from ?? "—"}</span>{" → "}</> : null}
              <span className="font-medium">{c.to ?? "—"}</span>
            </dd>
          </div>
        ))}
      </dl>
      {p.summary.warnings.map((w, j) => (
        <p key={j} className="flex items-start gap-1.5 rounded-control bg-warning/10 px-2 py-1.5 text-foreground" dir="auto">
          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />{w}
        </p>
      ))}
      {p.status === "pending" ? (
        <div className="flex flex-wrap gap-2 border-t pt-2">
          <Button type="button" size="sm" variant="brand" disabled={busy} onClick={() => onDecide(p.id, "confirm")} data-testid="ai-confirm">
            {busy ? <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> : <CheckIcon className="size-3.5" aria-hidden />}{t("confirm")}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onDecide(p.id, "reject")} data-testid="ai-reject">
            <XIcon className="size-3.5" aria-hidden />{t("reject")}
          </Button>
          <span className="self-center text-[10px] text-muted-foreground">{t("confirmHint")}</span>
        </div>
      ) : null}
      {p.status === "confirmed" && p.result ? (
        <p className="border-t pt-2 font-medium text-success">
          {p.result.path && SAFE_PATH.test(p.result.path)
            ? <Link href={`/${locale}/${p.result.path}`} className="underline">{t("done")}</Link> : t("done")}
        </p>
      ) : null}
      {p.status === "failed" ? <p className="border-t pt-2 text-danger" dir="auto">{t("failed")}{p.error ? `: ${p.error}` : ""}</p> : null}
    </div>
  );
}

export interface IntelligenceChatProps {
  locale: "en" | "ar";
  compact?: boolean;
  conversationId?: string | null;
  onConversation?: (id: string) => void;
  suggestions?: string[];
}

export function IntelligenceChat({ locale, compact, conversationId: initialId = null, onConversation, suggestions = [] }: IntelligenceChatProps) {
  const t = useTranslations("intelligence");
  const [conversationId, setConversationId] = useState<string | null>(initialId);
  const [items, setItems] = useState<Item[]>([]);
  const [proposals, setProposals] = useState<Record<string, Proposal>>({});
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [notConnected, setNotConnected] = useState(false);
  const feed = useRef<HTMLDivElement | null>(null);

  // The parent remounts this component (key) to switch conversations; this only loads the stored one.
  useEffect(() => {
    if (!initialId) return;
    let live = true;
    void api<{ items: Item[]; proposals: Proposal[] }>(`/api/v1/intelligence/conversations/${initialId}`).then((r) => {
      if (!live || !r.ok) return;
      // Proposals are shown after the assistant message of the turn they belong to (chronological approximation: at the end).
      const props = r.data.proposals;
      setProposals(Object.fromEntries(props.map((p) => [p.id, p])));
      setItems([...r.data.items, ...(props.length ? [{ kind: "proposals" as const, ids: props.map((p) => p.id) }] : [])]);
    });
    return () => { live = false; };
  }, [initialId]);

  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [items, sending]);

  const errorText = (code: string) => (t.has(`errors.${code}`) ? t(`errors.${code}`) : t("errors.INTERNAL"));

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || sending) return;
    setInput("");
    setSending(true);
    setItems((x) => [...x, { kind: "user", text: message }]);
    const r = await api<{ conversationId: string; reply: string; stopReason: string | null; model: string | null; tools: string[]; proposals: Proposal[] }>(
      "/api/v1/intelligence/chat", { conversationId: conversationId ?? undefined, message });
    setSending(false);
    if (!r.ok) {
      if (r.code === "AI_NOT_CONFIGURED") setNotConnected(true);
      setItems((x) => [...x, { kind: "error", text: errorText(r.code) }]);
      return;
    }
    const d = r.data;
    if (!conversationId) { setConversationId(d.conversationId); onConversation?.(d.conversationId); }
    setProposals((p) => ({ ...p, ...Object.fromEntries(d.proposals.map((x) => [x.id, x])) }));
    setItems((x) => [
      ...x,
      ...(d.tools.length ? [{ kind: "tools" as const, names: [...new Set(d.tools)] }] : []),
      ...(d.reply ? [{ kind: "assistant" as const, text: d.reply, model: d.model }] : []),
      ...(d.stopReason === "refusal" ? [{ kind: "error" as const, text: t("errors.REFUSAL") }] : []),
      ...(d.proposals.length ? [{ kind: "proposals" as const, ids: d.proposals.map((p) => p.id) }] : []),
    ]);
  };

  const decide = async (id: string, decision: "confirm" | "reject") => {
    setDeciding(id);
    const r = await api<Proposal>(`/api/v1/intelligence/proposals/${id}`, { decision });
    setDeciding(null);
    if (r.ok) setProposals((p) => ({ ...p, [id]: r.data }));
    else setItems((x) => [...x, { kind: "error", text: errorText(r.code) }]);
  };

  const onSubmit = (e: FormEvent) => { e.preventDefault(); void send(input); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); }
  };
  const pendingIds = Object.values(proposals).filter((p) => p.status === "pending").map((p) => p.id);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-3", compact ? "text-xs" : "text-sm")}>
      {notConnected ? <p className="rounded-control border border-warning/50 bg-warning/10 px-3 py-2 text-xs">{t("notConnected")}</p> : null}
      <div ref={feed} className="alwasl-scroll flex min-h-[220px] flex-1 flex-col gap-3 overflow-y-auto pe-0.5" aria-live="polite" data-testid="ai-feed">
        {items.length === 0 ? (
          <div className="grid gap-2">
            <p className="flex items-center gap-2 text-muted-foreground"><SparklesIcon className="size-4 text-brand" aria-hidden />{t("intro")}</p>
            {suggestions.length ? <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t("suggestedTitle")}</span> : null}
            <div className={cn("grid gap-1.5", !compact && "sm:grid-cols-2")}>
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => void send(s)}
                  className="rounded-control border bg-surface px-3 py-2 text-start transition-colors hover:border-brand/60 hover:bg-muted">{s}</button>
              ))}
            </div>
          </div>
        ) : items.map((it, i) => {
          if (it.kind === "user") return <div key={i} className="ms-8 whitespace-pre-wrap rounded-control bg-brand px-3 py-2 font-medium text-brand-foreground" dir="auto">{it.text}</div>;
          if (it.kind === "assistant") return (
            <div key={i} className="me-2 grid gap-1 rounded-control border bg-surface px-3 py-2" dir="auto" data-testid="ai-answer">
              <Markdown text={it.text} locale={locale} />
              {it.model ? <span className="text-[10px] text-muted-foreground" dir="ltr">{t("answeredBy", { model: it.model })}</span> : null}
            </div>
          );
          if (it.kind === "tools") return (
            <p key={i} className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              <WrenchIcon className="size-3" aria-hidden />{t("usedTools")}
              {it.names.map((n) => <span key={n} className="rounded-full border px-1.5 py-px font-mono">{t.has(`tools.${n}`) ? t(`tools.${n}`) : n}</span>)}
            </p>
          );
          if (it.kind === "error") return <p key={i} role="alert" className="rounded-control border border-danger/50 bg-danger/10 px-3 py-2 text-danger">{it.text}</p>;
          return (
            <div key={i} className="grid gap-2">
              {it.ids.map((id) => proposals[id]
                ? <ProposalCard key={id} p={proposals[id]!} locale={locale} busy={deciding === id} onDecide={decide} /> : null)}
            </div>
          );
        })}
        {sending ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2Icon className="size-4 animate-spin" aria-hidden />{t("thinking")}</p> : null}
      </div>
      {pendingIds.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-control border bg-muted/40 px-3 py-2 text-xs">
          <span>{t("pendingCount", { count: pendingIds.length })}</span>
          <Button type="button" size="sm" variant="brand" disabled={!!deciding}
            onClick={async () => { for (const id of pendingIds) await decide(id, "confirm"); }}>{t("confirmAll")}</Button>
        </div>
      ) : null}
      <form onSubmit={onSubmit} className="flex items-end gap-1.5 border-t pt-2.5">
        <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} rows={compact ? 1 : 2} maxLength={4000}
          placeholder={t("placeholder")} aria-label={t("placeholder")} dir="auto" data-testid="ai-input"
          className="max-h-40 min-h-9 min-w-0 flex-1 resize-y rounded-control border border-input bg-background px-2.5 py-2 outline-none focus-visible:border-brand" />
        <Button type="submit" variant="brand" size="sm" disabled={sending || !input.trim()} aria-label={t("send")} className="h-9 w-9 shrink-0 p-0" data-testid="ai-send">
          <SendHorizontalIcon className="size-3.5 rtl:rotate-180" aria-hidden />
        </Button>
      </form>
      <p className="text-[10px] text-muted-foreground">{t("disclaimer")}</p>
    </div>
  );
}
