import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Amount, BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, formGrid, ResourceSelect, SportsForm, SportsStatus, smallBtn, submitBtn, Tabs, TextField, WhenCell } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { RequestForm } from "@/components/services/request-form";
import { RequestList } from "@/components/services/request-list";
import { listServiceRequests, requestCatalogue, requestCounts } from "@/modules/services/server/queries";
import { businessDateOf } from "@/lib/dates";
import { listPackages, listParties, resourceOptions } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.parties"))("title") };
}

export default async function PartiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const sp = await searchParams;
  const when = one(sp.when) === "past" ? "past" : "upcoming";
  const manage = can(actor, "sports.manage");
  const [packages, parties, resources] = await Promise.all([listPackages(actor), listParties(actor, when), manage ? resourceOptions(actor) : []]);
  const active = packages.filter((p) => p.active);
  // The party area first in the picker (it is a resource like any other; staff may still choose another space).
  const counts = await requestCounts(actor, "party", parties.map((p) => p.id));
  const picked = parties.find((p) => p.id === one(sp.party));
  const tsv = await getTranslations("services");
  const [extras, catalogue] = picked ? await Promise.all([listServiceRequests(actor, { target: { kind: "party", id: picked.id } }), requestCatalogue(actor)]) : [[], []];
  const back = `app/parties?party=${picked?.id ?? ""}${when === "past" ? "&when=past" : ""}`;
  const sorted = [...resources].sort((a, b) => Number(/party/i.test(b.nameEn)) - Number(/party/i.test(a.nameEn)));

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-parties">
      <PageHeader title={t("parties.title")} subtitle={t("parties.subtitle")} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("parties.new")}</h2>
          <SportsForm op="party.create" back="app/parties" locale={locale} className="grid gap-3">
            <div className={formGrid}>
              <ResourceSelect id="p-res" resources={sorted} locale={locale} label={t("fields.space")} />
              <TextField id="p-date" name="date" type="date" label={t("fields.date")} required defaultValue={businessDateOf(new Date())} />
              <TextField id="p-start" name="startTime" type="time" step={1800} label={t("fields.start")} required defaultValue="16:00" />
              <Field label={t("fields.package")} htmlFor="p-pkg">
                <Select id="p-pkg" name="packageId">
                  <option value="">{t("parties.noPackage")}</option>
                  {active.map((p) => <option key={p.id} value={p.id}>{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn} · {p.duration} {t("min")}</option>)}
                </Select>
              </Field>
              <TextField id="p-dur" name="duration" type="number" min={60} max={480} step={30} label={t("fields.duration")} hint={t("parties.durationHint")} />
              <TextField id="p-guests" name="guests" type="number" min={1} max={500} label={t("fields.guests")} required defaultValue={15} />
              <TextField id="p-host" name="hostName" label={t("fields.host")} required maxLength={120} />
              <TextField id="p-phone" name="hostPhone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
              <TextField id="p-cel" name="celebrantName" label={t("fields.celebrant")} maxLength={120} />
              <TextField id="p-age" name="celebrantAge" type="number" min={1} max={120} label={t("fields.age")} />
              <TextField id="p-notes" name="notes" label={t("fields.notes")} className="sm:col-span-2" maxLength={2000} />
            </div>
            <div><button type="submit" className={submitBtn}>{t("parties.create")}</button></div>
          </SportsForm>
        </Panel>
      ) : null}

      {picked ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h2 className="font-medium">{tsv("panelTitle", { kind: locale === "en" ? tsv("kind.party").toLowerCase() : tsv("kind.party") })} — {picked.host}</h2>
            <Link className={smallBtn} href={`/${locale}/app/parties${when === "past" ? "?when=past" : ""}`}>✕</Link>
          </div>
          <RequestList rows={extras} locale={locale} back={back} showTarget={false}
            canDecide={can(actor, "bookings.modify") || manage} canCharge={can(actor, "pos.sell")} />
          {(can(actor, "bookings.create") || manage) && picked.status === "confirmed" ? (
            <div className="border-t"><RequestForm locale={locale} back={back} catalogue={catalogue} target={`party:${picked.id}`} /></div>) : null}
        </Panel>
      ) : null}

      <Panel>
        <div className="border-b p-3">
          <Tabs current={when} items={[
            { key: "upcoming", href: `/${locale}/app/parties`, label: t("upcoming") },
            { key: "past", href: `/${locale}/app/parties?when=past`, label: t("past") },
          ]} />
        </div>
        {parties.length === 0 ? <div className="p-4"><EmptyState title={t("parties.empty")} /></div> : (
          <Table>
            <caption className="sr-only">{t("parties.title")}</caption>
            <THead><TR><TH>{t("fields.when")}</TH><TH>{t("fields.host")}</TH><TH>{t("fields.celebrant")}</TH><TH>{t("fields.guests")}</TH><TH>{t("fields.package")}</TH><TH>{t("fields.status")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {parties.map((p) => (
                <TR key={p.id}>
                  <TD><WhenCell start={p.start} end={p.end} locale={locale} /><span className="block text-xs text-muted-foreground">{locale === "ar" ? p.resourceAr : p.resourceEn} · <span dir="ltr">{p.reference}</span></span></TD>
                  <TD>{p.host} {p.phone ? <span dir="ltr" className="block text-xs text-muted-foreground">{p.phone}</span> : null}</TD>
                  <TD>{p.celebrant ?? "—"}{p.age ? ` (${p.age})` : ""}</TD>
                  <TD className="tabular-nums">{p.guests}</TD>
                  <TD>{(locale === "ar" ? p.packageAr ?? p.packageEn : p.packageEn) ?? "—"}
                    <Link className="block text-xs underline-offset-2 hover:underline" href={`/${locale}/app/parties?party=${p.id}${when === "past" ? "&when=past" : ""}`}>
                      {`${tsv("queue")} (${counts.get(p.id)?.total ?? 0})`}{counts.get(p.id)?.open ? ` · ${counts.get(p.id)!.open} ${tsv("view.open").toLowerCase()}` : ""}</Link></TD>
                  <TD><SportsStatus value={p.status} /></TD>
                  {manage ? <TD>{p.status === "confirmed" ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <SportsForm op="party.transition" back="app/parties" locale={locale}>
                        <input type="hidden" name="partyId" value={p.id} /><input type="hidden" name="to" value="completed" />
                        <button type="submit" className={smallBtn}>{t("parties.complete")}</button>
                      </SportsForm>
<MoreActions label={t("parties.cancel")}>
                      <SportsForm op="party.transition" back="app/parties" locale={locale} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="partyId" value={p.id} /><input type="hidden" name="to" value="cancelled" />
                        <TextField id={`pr-${p.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                        <button type="submit" className={dangerBtn}>{t("parties.cancel")}</button>
                      </SportsForm>
</MoreActions>
                    </div>
                  ) : null}</TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("parties.packages")}</h2>
        {packages.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("parties.noPackages")}</p> : (
          <Table>
            <caption className="sr-only">{t("parties.packages")}</caption>
            <THead><TR><TH>{t("fields.name")}</TH><TH>{t("fields.duration")}</TH><TH>{t("fields.maxGuests")}</TH><TH>{t("fields.price")}</TH><TH>{t("fields.inclusions")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {packages.map((p) => (
                <TR key={p.id} className={p.active ? undefined : "opacity-60"}>
                  <TD className="font-medium">{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn}</TD>
                  <TD className="tabular-nums">{p.duration} {t("min")}</TD>
                  <TD className="tabular-nums">{p.maxGuests}</TD>
                  <TD>{p.priceMinor ? <Amount minor={p.priceMinor} currency={p.currency} locale={locale} /> : t("priceTbc")}</TD>
                  <TD className="max-w-xs text-sm">{p.inclusions ?? "—"}</TD>
                  {manage ? <TD>
                    <SportsForm op="package.active" back="app/parties" locale={locale}>
                      <input type="hidden" name="packageId" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{p.active ? t("parties.retire") : t("parties.reactivate")}</button>
                    </SportsForm>
                  </TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {manage ? (
          <SportsForm op="package.create" back="app/parties" locale={locale} className="grid gap-3 border-t p-3" label={t("parties.addPackage")}>
            <div className={formGrid}>
              <TextField id="pk-en" name="nameEn" label={t("fields.nameEn")} required maxLength={80} />
              <TextField id="pk-ar" name="nameAr" label={t("fields.nameAr")} maxLength={80} dir="rtl" />
              <TextField id="pk-dur" name="duration" type="number" min={60} max={480} step={30} label={t("fields.duration")} required defaultValue={120} />
              <TextField id="pk-max" name="maxGuests" type="number" min={1} max={500} label={t("fields.maxGuests")} required defaultValue={20} />
              <TextField id="pk-price" name="price" label={t("fields.price")} hint={t("moneyNotCollected")} placeholder="0.00" dir="ltr" />
              <TextField id="pk-inc" name="inclusions" label={t("fields.inclusions")} className="sm:col-span-3" maxLength={2000} />
            </div>
            <div><button type="submit" className={smallBtn}>{t("parties.addPackage")}</button></div>
          </SportsForm>
        ) : null}
      </Panel>
    </div>
  );
}
