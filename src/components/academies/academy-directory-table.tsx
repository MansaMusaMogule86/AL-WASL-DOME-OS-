"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AcademyLogo } from "@/components/academies/academy-logo";
import { RelationshipBadge, VerificationBadge, Weekdays } from "@/components/academies/academy-ui";
import {
  ColumnVisibilityMenu,
  CurrencyCell,
  DataTableRowActions,
  DataTableToolbar,
  DateCell,
  EntityCell,
  StatusBadge,
  TruncatedText,
  type RowActionItem,
} from "@/components/ui/data-table";
import { Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import type { AcademyRow } from "@/modules/academies/server/queries";

export interface AcademyDirectoryTableProps {
  rows: AcademyRow[];
  locale: "en" | "ar";
  canManage: boolean;
  total: number;
}

/**
 * Operational Academy Directory table:
 * - Single-line headers, badges, dates (29 Nov 2026), and currency cells.
 * - Operational default columns: Academy, Relationship, Contract, Contact, Training Days, Outstanding, Actions.
 * - Optional research columns (Verification, Sources) toggleable via Columns menu + Standard/Compact row density.
 */
export function AcademyDirectoryTable({ rows, locale, canManage, total }: AcademyDirectoryTableProps) {
  const t = useTranslations("academies");
  const tc = useTranslations("common");
  const [showVerification, setShowVerification] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [density, setDensity] = useState<"standard" | "compact">("standard");

  const base = `/${locale}/app/academies`;
  const displayName = (a: AcademyRow) => (locale === "ar" && a.nameAr ? a.nameAr : a.nameEn);
  const rowHeight = density === "compact" ? "h-14" : "h-[60px]"; // fits the 48 px logo

  const buildActions = (a: AcademyRow): RowActionItem[] => {
    const items: RowActionItem[] = [
      { key: "view", label: t("actions.view"), href: `${base}/${a.id}` },
    ];
    if (canManage && !a.archivedAt) {
      items.push({ key: "edit", label: t("actions.edit"), href: `${base}/${a.id}/edit` });
    }
    if (a.phone) {
      items.push({ key: "call", label: t("actions.call"), href: `tel:${a.phone}` });
    }
    if (a.email) {
      items.push({ key: "email", label: t("actions.sendEmail"), href: `mailto:${a.email}` });
    }
    if (a.website) {
      items.push({ key: "website", label: t("actions.visitWebsite"), href: a.website, external: true });
    }
    return items;
  };

  return (
    <div data-tour="academy-table" className="grid gap-3">
      <DataTableToolbar>
        <p className="text-xs text-muted-foreground">{t("directory.results", { count: total })}</p>
        <ColumnVisibilityMenu
          label={t("directory.columnsButton")}
          columns={[
            { id: "verification", label: t("columns.verification"), visible: showVerification },
            { id: "sources", label: t("columns.sources"), visible: showSources },
          ]}
          onToggle={(id) => {
            if (id === "verification") setShowVerification((v) => !v);
            if (id === "sources") setShowSources((v) => !v);
          }}
          density={density}
          onDensityChange={setDensity}
          densityLabels={{
            heading: t("directory.density"),
            standard: t("directory.densityStandard"),
            compact: t("directory.densityCompact"),
          }}
        />
      </DataTableToolbar>

      <Panel className="overflow-hidden">
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH className="sticky start-0 z-20 min-w-[260px] max-w-[320px] bg-surface">
                {t("columns.academy")}
              </TH>
              <TH className="min-w-[130px]">{t("columns.relationship")}</TH>
              <TH className="min-w-[125px]">{t("columns.contract")}</TH>
              <TH className="min-w-[180px] max-w-[220px]">{t("columns.primaryContact")}</TH>
              <TH className="min-w-[155px]">{t("columns.trainingDays")}</TH>
              <TH className="min-w-[120px] text-end">{t("columns.outstanding")}</TH>
              {showVerification ? <TH className="min-w-[130px]">{t("columns.verification")}</TH> : null}
              {showSources ? <TH className="min-w-[160px]">{t("columns.sources")}</TH> : null}
              <TH className="w-[56px] text-end">{tc("actions")}</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((a) => {
              const name = displayName(a);
              return (
                <TR key={a.id} className={cn(rowHeight, "group")}>
                  {/* Sticky primary identifier column */}
                  <TD className="sticky start-0 z-10 min-w-[260px] max-w-[320px] bg-surface-raised group-hover:bg-muted/35">
                    <EntityCell
                      media={
                        <AcademyLogo
                          academyId={a.id}
                          slug={a.slug}
                          name={name}
                          color={a.color}
                          logoMode={a.logoMode}
                          logoStoragePath={a.logoStoragePath}
                          size="table"
                          alt={t("branding.logoAlt", { name })}
                        />
                      }
                      title={
                        <Link href={`${base}/${a.id}`} title={name} className="block truncate font-medium hover:underline">
                          {name}
                        </Link>
                      }
                      subtitle={<TruncatedText text={t(`category.${a.category}`)} />}
                    />
                  </TD>

                  <TD className="whitespace-nowrap">
                    <RelationshipBadge value={a.relationshipStatus} />
                  </TD>

                  <TD className="whitespace-nowrap">
                    <StatusBadge tone="neutral" title={t("noContract")}>
                      {t("contractNotRecorded")}
                    </StatusBadge>
                  </TD>

                  <TD className="min-w-[180px] max-w-[220px]">
                    {a.primaryContact ? (
                      <div className="grid min-w-0 gap-0.5">
                        <TruncatedText text={a.primaryContact.name} className="text-[13px] font-medium text-foreground" />
                        {a.primaryContact.phone ? (
                          <span dir="ltr" className="truncate font-mono text-[11px] tabular-nums text-muted-foreground">
                            {a.primaryContact.phone}
                          </span>
                        ) : null}
                      </div>
                    ) : a.phone ? (
                      <span dir="ltr" className="block truncate font-mono text-[12px] tabular-nums text-muted-foreground">
                        {a.phone}
                      </span>
                    ) : (
                      <span className="whitespace-nowrap text-muted-foreground">—</span>
                    )}
                  </TD>

                  <TD className="whitespace-nowrap">
                    <Weekdays days={a.advertisedWeekdays} />
                  </TD>

                  <TD className="whitespace-nowrap text-end">
                    <CurrencyCell amountMinor={null} locale={locale} unavailableReason={t("pendingFinance")} />
                  </TD>

                  {showVerification ? (
                    <TD className="whitespace-nowrap">
                      <VerificationBadge value={a.verificationStatus} />
                    </TD>
                  ) : null}

                  {showSources ? (
                    <TD className="whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 whitespace-nowrap text-xs">
                        <span className="font-mono font-medium tabular-nums text-foreground">{a.sourceCount}</span>
                        {a.lastCheckedOn ? (
                          <>
                            <span className="text-muted-foreground">·</span>
                            <DateCell value={a.lastCheckedOn} locale={locale} />
                          </>
                        ) : null}
                      </div>
                    </TD>
                  ) : null}

                  <TD className="whitespace-nowrap text-end">
                    <DataTableRowActions
                      ariaLabel={`${tc("actions")}: ${name}`}
                      items={buildActions(a)}
                    />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Panel>
    </div>
  );
}
