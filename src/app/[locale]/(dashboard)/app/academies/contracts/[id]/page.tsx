import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContractForm } from "@/components/academies/contract-form";
import { AcademyName, OpsNotice, OpsStatus, fmtMinor, one, type Search } from "@/components/academies/ops-ui";
import { Alert, Badge, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { addDays, businessDateOf, formatDateTime, type BusinessDate } from "@/lib/dates";
import { allocationInput, CONTRACT_TRANSITIONS, contractDisplay, opsErrorKey } from "@/modules/academies/operations";
import {
  addSlotAction, allocateContractAction, removeSlotAction, renewContractAction, transitionContractAction,
} from "@/modules/academies/server/operations-actions";
import { getAcademySettings, getContract, previewAllocation } from "@/modules/academies/server/operations";
import { listAcademySummaries } from "@/modules/academies/server/queries";
import { listResources } from "@/modules/bookings/server/service";

export async function generateMetadata() {
  return { title: (await getTranslations("nav"))("items.academyContracts") };
}

const btn = "inline-flex h-9 items-center rounded-control px-4 text-sm font-semibold";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ContractPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "academies.read");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("academyOps");
  const tw = await getTranslations("academies.weekday");
  const sp = await searchParams;
  const [k, settings] = await Promise.all([getContract(actor, id), getAcademySettings(actor)]);
  if (!k) notFound();

  const today = businessDateOf(new Date());
  const display = contractDisplay(k, today, settings.renewalReminderDays);
  const canManage = can(actor, "academies.manage");
  const canApprove = can(actor, "organization.ownership") || (settings.managersCanApprove && canManage);
  const canAllocate = canManage && can(actor, "bookings.recurring");
  const isDraft = k.status === "draft";
  const [resources, academies] = isDraft && canManage ? await Promise.all([listResources(actor), listAcademySummaries(actor, 200)]) : [[], []];
  const activeResources = resources.filter((r) => r.status === "active");

  // Allocation preview (engine dry run) when a range was requested.
  const range = allocationInput.safeParse({ from: one(sp.from), to: one(sp.to), skipConflicts: false });
  let preview: Awaited<ReturnType<typeof previewAllocation>> | null = null;
  let previewError: string | null = null;
  if (canAllocate && k.status === "active" && range.success) {
    try {
      preview = await previewAllocation(actor, k.id, range.data.from, range.data.to);
    } catch (e) {
      previewError = opsErrorKey(e);
    }
  }
  const defaultFrom = (k.startsOn > today ? k.startsOn : today) as BusinessDate;
  const defaultTo = [addDays(defaultFrom, 27), k.endsOn].sort()[0]!;
  const slotLabel = (slotId: string | null) => {
    const s = k.slots.find((x) => x.id === slotId);
    return s ? `${tw(String(s.weekday))} ${s.startTime} · ${s.resourceName.replace(/^DEMO\s+/i, "")}` : "—";
  };
  const transitions = CONTRACT_TRANSITIONS[k.status].filter((x) => (x.approval ? canApprove : canManage));
  const timeFmt = (iso: string) => formatDateTime(new Date(iso), locale, undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={<span className="inline-flex flex-wrap items-center gap-3"><span dir="ltr" className="font-mono">{k.reference}</span><OpsStatus status={display.label} /></span>}
        subtitle={`${k.title} · ${t("contracts.version", { v: k.version })}`}
        actions={<Link href={`/${locale}/app/academies/contracts`} className="text-sm text-muted-foreground hover:underline">{t("contracts.backToList")}</Link>}
      />
      <OpsNotice sp={sp} />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <AcademyName academy={k.academy} locale={locale} />
        {k.supersedesId ? <Link className="hover:underline" href={`/${locale}/app/academies/contracts/${k.supersedesId}`}>{t("contracts.previousVersion")}</Link> : null}
        {k.successorId ? <Link className="hover:underline" href={`/${locale}/app/academies/contracts/${k.successorId}`}>{t("contracts.nextVersion")}</Link> : null}
        {display.renewalDue ? <Badge tone="warning">{t("contracts.daysLeft", { days: display.daysLeft })}</Badge> : null}
      </div>
      {k.statusReason && !isDraft ? <Alert tone="info">{t("contracts.lastReason", { reason: k.statusReason })}</Alert> : null}

      {/* Terms */}
      <Panel className="grid gap-4 p-5" aria-labelledby="terms-h">
        <h2 id="terms-h" className="font-semibold">{t("contracts.terms")}</h2>
        {isDraft && canManage ? (
          <ContractForm
            locale={locale}
            academies={academies}
            contract={{ id: k.id, academyId: k.academy.id, title: k.title, startsOn: k.startsOn, endsOn: k.endsOn, billingBasis: k.billingBasis, rateMinor: k.rateMinor, depositMinor: k.depositMinor, holidayDates: k.holidayDates, termsNotes: k.termsNotes }}
          />
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr_auto_1fr]">
            <dt className="text-muted-foreground">{t("fields.period")}</dt><dd dir="ltr" className="text-start font-mono text-xs">{k.startsOn} → {k.endsOn}</dd>
            <dt className="text-muted-foreground">{t("fields.billingBasis")}</dt><dd>{t(`billing.${k.billingBasis}`)}</dd>
            <dt className="text-muted-foreground">{t("fields.rate")}</dt><dd dir="ltr" className="text-start">{fmtMinor(k.rateMinor, k.currency, locale) ?? t("contracts.notRecorded")}</dd>
            <dt className="text-muted-foreground">{t("fields.deposit")}</dt><dd dir="ltr" className="text-start">{fmtMinor(k.depositMinor, k.currency, locale) ?? t("contracts.notRecorded")}</dd>
            <dt className="text-muted-foreground">{t("fields.holidays")}</dt><dd dir="ltr" className="text-start font-mono text-xs">{k.holidayDates.join(", ") || "—"}</dd>
            <dt className="text-muted-foreground">{t("fields.approvedAt")}</dt><dd>{k.approvedAt ? timeFmt(k.approvedAt) : "—"}</dd>
            {k.termsNotes ? <><dt className="text-muted-foreground">{t("fields.termsNotes")}</dt><dd className="whitespace-pre-line sm:col-span-3">{k.termsNotes}</dd></> : null}
          </dl>
        )}
        <p className="text-xs text-muted-foreground">{t("contracts.termsOnly")}</p>
      </Panel>

      {/* Weekly slots */}
      <Panel className="grid gap-3 p-5" aria-labelledby="slots-h">
        <h2 id="slots-h" className="font-semibold">{t("contracts.slots")}</h2>
        {k.slots.length === 0 ? <p className="text-sm text-muted-foreground">{t("contracts.noSlots")}</p> : (
          <Table>
            <THead><TR><TH>{t("fields.weekday")}</TH><TH>{t("fields.time")}</TH><TH>{t("fields.duration")}</TH><TH>{t("fields.facility")}</TH>{isDraft && canManage ? <TH /> : null}</TR></THead>
            <TBody>
              {k.slots.map((s) => (
                <TR key={s.id}>
                  <TD>{tw(String(s.weekday))}</TD>
                  <TD dir="ltr" className="text-start font-mono text-xs">{s.startTime}</TD>
                  <TD>{t("units.minutes", { m: s.durationMinutes })}</TD>
                  <TD>{s.resourceName.replace(/^DEMO\s+/i, "")}</TD>
                  {isDraft && canManage ? (
                    <TD className="text-end">
                      <form action={removeSlotAction}>
                        <input type="hidden" name="locale" value={locale} /><input type="hidden" name="contractId" value={k.id} /><input type="hidden" name="slotId" value={s.id} />
                        <button type="submit" className="text-xs text-danger hover:underline">{t("actions.remove")}</button>
                      </form>
                    </TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {isDraft && canManage ? (
          <form action={addSlotAction} className="flex flex-wrap items-end gap-2 border-t pt-3" data-testid="slot-form">
            <input type="hidden" name="locale" value={locale} /><input type="hidden" name="contractId" value={k.id} />
            <label className="grid gap-1 text-xs font-medium">{t("fields.facility")}
              <Select name="resourceId" required defaultValue={settings.defaultResourceId ?? ""} className="w-48">
                <option value="" disabled>{t("fields.chooseFacility")}</option>
                {activeResources.map((r) => <option key={r.id} value={r.id}>{r.nameEn.replace(/^DEMO\s+/i, "")}</option>)}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.weekday")}
              <Select name="weekday" className="w-32">{[1, 2, 3, 4, 5, 6, 7].map((d) => <option key={d} value={d}>{tw(String(d))}</option>)}</Select>
            </label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.time")}
              <Input name="startTime" type="time" step={1800} required dir="ltr" defaultValue="17:00" className="w-32" />
            </label>
            <label className="grid gap-1 text-xs font-medium">{t("fields.durationMinutes")}
              <Input name="durationMinutes" type="number" min={30} max={600} step={30} required dir="ltr" defaultValue={settings.defaultSessionMinutes} className="w-28" />
            </label>
            <button type="submit" className={`${btn} border bg-surface hover:bg-muted`}>{t("actions.addSlot")}</button>
          </form>
        ) : null}
      </Panel>

      {/* Workflow */}
      {transitions.length > 0 || (canManage && !isDraft && k.status !== "pending_approval" && !k.successorId) ? (
        <Panel className="grid gap-3 p-5" aria-labelledby="flow-h">
          <h2 id="flow-h" className="font-semibold">{t("contracts.workflow")}</h2>
          {k.status === "pending_approval" && !canApprove ? <p className="text-sm text-muted-foreground">{t("contracts.awaitingApproval")}</p> : null}
          <div className="flex flex-wrap gap-3">
            {transitions.map((x) => (
              <form key={x.action} action={transitionContractAction} className="flex flex-wrap items-end gap-2 rounded-control border p-2">
                <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={k.id} /><input type="hidden" name="to" value={x.to} />
                {x.needsReason ? <Input name="reason" required minLength={3} maxLength={500} placeholder={t("fields.reason")} aria-label={t("fields.reason")} className="w-56" /> : null}
                <button type="submit" className={`${btn} ${["approve", "submit", "resume"].includes(x.action) ? "bg-brand text-brand-foreground hover:bg-brand-hover" : ["terminate", "reject", "discard", "end"].includes(x.action) ? "bg-danger text-danger-foreground" : "border bg-surface hover:bg-muted"}`}>
                  {t(`transitions.${x.action}`)}
                </button>
              </form>
            ))}
          </div>
          {canManage && !isDraft && k.status !== "pending_approval" && !k.successorId ? (
            <form action={renewContractAction} className="flex flex-wrap items-end gap-2 border-t pt-3">
              <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={k.id} />
              <label className="grid gap-1 text-xs font-medium">{t("fields.startsOn")}<Input name="startsOn" type="date" required dir="ltr" defaultValue={addDays(k.endsOn as BusinessDate, 1)} /></label>
              <label className="grid gap-1 text-xs font-medium">{t("fields.endsOn")}<Input name="endsOn" type="date" required dir="ltr" defaultValue={addDays(k.endsOn as BusinessDate, 365)} /></label>
              <button type="submit" className={`${btn} border bg-surface hover:bg-muted`}>{t("actions.renew")}</button>
              <span className="text-xs text-muted-foreground">{t("contracts.renewHint")}</span>
            </form>
          ) : null}
        </Panel>
      ) : null}

      {/* Allocation */}
      <Panel className="grid gap-3 p-5" aria-labelledby="alloc-h" data-testid="allocation">
        <h2 id="alloc-h" className="font-semibold">{t("contracts.allocation")}</h2>
        {k.status !== "active" ? <p className="text-sm text-muted-foreground">{t("contracts.allocationNeedsActive")}</p> : !canAllocate ? (
          <p className="text-sm text-muted-foreground">{t("contracts.allocationForbidden")}</p>
        ) : (
          <>
            <form method="get" className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs font-medium">{t("fields.from")}<Input name="from" type="date" required dir="ltr" min={k.startsOn} max={k.endsOn} defaultValue={range.success ? range.data.from : defaultFrom} /></label>
              <label className="grid gap-1 text-xs font-medium">{t("fields.to")}<Input name="to" type="date" required dir="ltr" min={k.startsOn} max={k.endsOn} defaultValue={range.success ? range.data.to : defaultTo} /></label>
              <button type="submit" className={`${btn} border bg-surface hover:bg-muted`}>{t("actions.preview")}</button>
              <span className="text-xs text-muted-foreground">{t("contracts.previewHint")}</span>
            </form>
            {previewError ? <Alert tone="danger">{t(`errors.${previewError}`)}</Alert> : null}
            {preview ? (
              <>
                <p className="text-sm">
                  {t("contracts.previewSummary", { ok: preview.filter((p) => p.ok && p.problem !== "holiday").length, conflicts: preview.filter((p) => !p.ok).length, holidays: preview.filter((p) => p.problem === "holiday").length })}
                </p>
                <div className="max-h-72 overflow-auto rounded-control border">
                  <Table>
                    <THead><TR><TH>{t("fields.session")}</TH><TH>{t("fields.slot")}</TH><TH>{t("fields.result")}</TH></TR></THead>
                    <TBody>
                      {preview.map((p) => (
                        <TR key={`${p.slotId}-${p.start}`}>
                          <TD className="whitespace-nowrap">{timeFmt(p.start)}</TD>
                          <TD className="whitespace-nowrap">{slotLabel(p.slotId)}</TD>
                          <TD>{p.problem === "holiday" ? <Badge>{t("preview.holiday")}</Badge> : p.ok ? <Badge tone="success" dot>{t("preview.ok")}</Badge> : <Badge tone="danger" dot>{t("preview.conflict")}</Badge>}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
                <form action={allocateContractAction} className="flex flex-wrap items-center gap-3">
                  <input type="hidden" name="locale" value={locale} /><input type="hidden" name="id" value={k.id} />
                  <input type="hidden" name="from" value={range.success ? range.data.from : ""} /><input type="hidden" name="to" value={range.success ? range.data.to : ""} />
                  <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="skipConflicts" className="size-4" /> {t("contracts.skipConflicts")}</label>
                  <button type="submit" className={`${btn} bg-brand text-brand-foreground hover:bg-brand-hover`}>{t("actions.allocate")}</button>
                </form>
              </>
            ) : null}
          </>
        )}
        {k.series.length > 0 ? (
          <Table>
            <THead><TR><TH>{t("fields.slot")}</TH><TH>{t("fields.period")}</TH><TH>{t("fields.status")}</TH><TH className="text-end">{t("fields.sessions")}</TH><TH className="text-end">{t("fields.upcoming")}</TH><TH className="text-end">{t("fields.cancelled")}</TH></TR></THead>
            <TBody>
              {k.series.map((s) => (
                <TR key={s.id}>
                  <TD className="whitespace-nowrap">{slotLabel(s.slotId)}</TD>
                  <TD dir="ltr" className="whitespace-nowrap text-start font-mono text-xs">{s.validFrom} → {s.validTo}</TD>
                  <TD><OpsStatus status={s.status} /></TD>
                  <TD className="text-end tabular-nums">{s.total}</TD>
                  <TD className="text-end tabular-nums">{s.upcoming}</TD>
                  <TD className="text-end tabular-nums">{s.cancelled}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        ) : null}
      </Panel>
    </div>
  );
}
