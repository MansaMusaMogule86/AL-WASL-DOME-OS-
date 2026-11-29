"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert, Badge, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { BULK_IDLE, BULK_MAX_ROWS, type BulkState } from "@/modules/bookings/bulk";
import { bulkAction } from "@/modules/bookings/server/bulk-action";

const btn = "inline-flex h-9 items-center rounded-control px-4 text-sm font-medium disabled:opacity-50";
const TEMPLATE = "resource,date,start,end,name,phone\n";

/** Dry-run first, explicit commit second. Failure report downloads as CSV (line numbers + error keys). */
export function BulkForm({ locale, codes }: { locale: "en" | "ar"; codes: string[] }) {
  const t = useTranslations("bookingOps");
  const [state, action, pending] = useActionState<BulkState, FormData>(bulkAction, BULK_IDLE);
  // Controlled: React resets uncontrolled fields after every form action, which would wipe the batch after the dry run.
  const [text, setText] = useState(TEMPLATE);
  const [skip, setSkip] = useState(false);
  const [previewed, setPreviewed] = useState<string | null>(null);
  const failures = state.rows.filter((r) => !r.ok);
  const problems = failures.length + state.parseErrors.length;
  const errLabel = (key?: string) => (key && t.has(`errors.${key}`) ? t(`errors.${key}`) : t("errors.generic"));

  const report = () => {
    const lines = ["line,problem"];
    for (const p of state.parseErrors) lines.push(`${p.line},${t(`bulk.parseErrors.${p.code}`).replace(/,/g, ";")}`);
    for (const r of failures) lines.push(`${r.line},${errLabel(r.error).replace(/,/g, ";")}`);
    return `data:text/csv;charset=utf-8,${encodeURIComponent(lines.join("\n"))}`;
  };

  return (
    <form action={action} className="grid gap-3" data-tour="bulk-form">
      <input type="hidden" name="locale" value={locale} />
      <label className="grid gap-1 text-sm font-medium">
        {t("bulk.batch")}
        <textarea
          name="batch"
          required
          rows={10}
          maxLength={20000}
          dir="ltr"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full rounded-control border border-input bg-background p-3 font-mono text-xs"
        />
      </label>
      <p className="text-xs text-muted-foreground">{t("bulk.format", { max: BULK_MAX_ROWS, codes: codes.join(", ") })}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="skipFailures" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> {t("bulk.skipFailures")}
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value="preview" disabled={pending} onClick={() => setPreviewed(text)} className={`${btn} border border-input bg-background hover:bg-muted`}>
          {pending ? t("bulk.working") : t("bulk.dryRun")}
        </button>
        <button type="submit" name="intent" value="commit" disabled={pending || state.phase !== "preview" || previewed !== text} className={`${btn} bg-primary text-primary-foreground hover:bg-brand-hover`}>
          {t("bulk.commit")}
        </button>
      </div>

      {state.error ? <Alert tone="danger" role="alert">{errLabel(state.error)}</Alert> : null}
      {state.phase === "committed" ? (
        <Alert tone="success">{t("bulk.committed", { created: state.created, failed: problems })}</Alert>
      ) : null}
      {state.phase === "preview" ? (
        <Alert tone={problems > 0 ? "warning" : "success"}>
          {t("bulk.previewSummary", { ok: state.rows.length - failures.length, bad: problems })}
        </Alert>
      ) : null}

      {state.rows.length + state.parseErrors.length > 0 ? (
        <div className="grid gap-2">
          <div className="max-h-96 overflow-auto rounded-panel border">
            <Table>
              <THead><TR><TH>{t("bulk.line")}</TH><TH>{t("fields.status")}</TH><TH>{t("fields.reference")}</TH></TR></THead>
              <TBody>
                {[
                  ...state.parseErrors.map((p) => ({ line: p.line, ok: false as const, text: t(`bulk.parseErrors.${p.code}`), ref: "" })),
                  ...state.rows.map((r) => ({ line: r.line, ok: r.ok, text: r.ok ? t("bulk.rowOk") : errLabel(r.error), ref: r.reference ?? "" })),
                ]
                  .sort((a, b) => a.line - b.line)
                  .map((r, i) => (
                    <TR key={`${r.line}-${i}`}>
                      <TD className="tabular">{r.line}</TD>
                      <TD><Badge dot tone={r.ok ? "success" : "danger"}>{r.text}</Badge></TD>
                      <TD className="font-mono text-xs">{r.ref || "—"}</TD>
                    </TR>
                  ))}
              </TBody>
            </Table>
          </div>
          {problems > 0 ? (
            <a href={report()} download="bulk-failures.csv" className="w-fit text-sm underline">{t("bulk.downloadReport")}</a>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
