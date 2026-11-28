import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { EmptyState } from "@/components/shared/states";
import { Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { AUDIT_PAGE_SIZE, listAuditLog } from "@/modules/staff/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("audit"))("title") };
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ before?: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "audit.read");
  const t = await getTranslations("audit");
  const { before } = await searchParams;
  const cursor = before && /^\d{1,19}$/.test(before) ? BigInt(before) : undefined;

  const rows = await listAuditLog(actor, cursor);
  const hasMore = rows.length > AUDIT_PAGE_SIZE;
  const page = rows.slice(0, AUDIT_PAGE_SIZE);
  const last = page.at(-1);

  return (
    <div className="mx-auto grid max-w-6xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <Panel>
        {page.length === 0 ? (
          <div className="p-4">
            <EmptyState title={t("empty")} />
          </div>
        ) : (
          <Table>
            <caption className="sr-only">{t("count", { count: page.length })}</caption>
            <THead>
              <TR>
                <TH>{t("when")}</TH>
                <TH>{t("actor")}</TH>
                <TH>{t("action")}</TH>
                <TH>{t("entity")}</TH>
                <TH>{t("reason")}</TH>
              </TR>
            </THead>
            <TBody>
              {page.map((r) => (
                <TR key={r.id.toString()}>
                  <TD className="tabular whitespace-nowrap text-muted-foreground">
                    {formatDateTime(r.occurredAt, locale, undefined, { dateStyle: "medium", timeStyle: "medium" })}
                  </TD>
                  <TD>
                    {r.actorType === "system"
                      ? t("system")
                      : (r.actorName ?? (r.actorUserId ? `${r.actorUserId.slice(0, 8)}…` : "—"))}
                  </TD>
                  <TD>
                    <code dir="ltr" className="font-mono text-xs">
                      {r.action}
                    </code>
                  </TD>
                  <TD dir="ltr" className="text-start font-mono text-xs text-muted-foreground">
                    {r.entityType}
                    {r.entityId ? `:${r.entityId.slice(0, 8)}` : ""}
                  </TD>
                  <TD className="max-w-xs truncate">{r.reason ?? ""}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <nav className="flex justify-between text-sm" aria-label={t("title")}>
        {cursor ? (
          <Link href={`/${locale}/app/audit`} className="underline-offset-4 hover:underline">
            {t("newer")}
          </Link>
        ) : (
          <span />
        )}
        {hasMore && last ? (
          <Link href={`/${locale}/app/audit?before=${last.id}`} className="underline-offset-4 hover:underline">
            {t("older")}
          </Link>
        ) : null}
      </nav>
    </div>
  );
}
