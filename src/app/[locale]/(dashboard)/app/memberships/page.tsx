import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { Amount, BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { CustomersForm } from "@/components/customers/form";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Alert, Badge, Field, Input, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listPlans, lookupCard } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("membershipsTitle") };
}

/**
 * Member desk: a USB NFC reader types the card UID followed by Enter into the focused field (keyboard mode) — no
 * browser NFC API needed; the digital card's QR text (M-XXXXXXXX) can be typed or scanned the same way.
 */
export default async function MembershipsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const sp = await searchParams;
  const code = one(sp.card).trim().slice(0, 64);
  const [plans, found] = await Promise.all([listPlans(actor), code ? lookupCard(actor, code) : null]);
  const manage = can(actor, "memberships.manage");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="memberships-desk">
      <PageHeader title={t("membershipsTitle")} subtitle={t("membershipsSubtitle")} />
      <BookingNotice sp={sp} />
      <Panel className="grid gap-3 p-4">
        <h2 className="font-semibold">{t("desk")}</h2>
        <form method="get" className="flex flex-wrap items-end gap-2" role="search" aria-label={t("desk")}>
          <Field label={t("tapOrType")} htmlFor="desk-card">
            <Input id="desk-card" name="card" autoFocus autoComplete="off" dir="ltr" className="w-72 font-mono" placeholder="M-XXXXXXXX / NFC" />
          </Field>
          <button type="submit" className={submitBtn}>{t("lookup")}</button>
        </form>
        <p className="text-xs text-muted-foreground">{t("deskHint")}</p>
        {code && !found ? <Alert tone="danger" role="alert">{t("notRecognised")}</Alert> : null}
        {found ? (
          <div className="grid gap-3 rounded-panel border p-4" style={{ borderColor: found.color ?? undefined }} role="status">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-lg font-semibold">{found.name}</span>
              <span>{locale === "ar" && found.planAr ? found.planAr : found.planEn}</span>
              <Badge dot tone={found.valid ? "success" : "danger"}>{found.valid ? t("valid") : found.status === "cancelled" ? t("cancelled") : t("notValidToday")}</Badge>
              <span className="text-xs text-muted-foreground">{found.via === "nfc" ? t("viaNfc") : t("viaDigital")}</span>
            </div>
            <p className="text-sm"><span dir="ltr">{found.startsOn} → {found.endsOn}</span>{found.phone ? <> · <span dir="ltr">{found.phone}</span></> : null}</p>
            {found.valid ? <p className="text-sm font-medium">{t("balance", { hours: found.hoursLeft, guests: found.guestsLeft })}</p> : null}
            <p className="text-xs text-muted-foreground">{t("verifyIdentity")}</p>
            <div className="flex flex-wrap items-end gap-2">
              {manage && found.valid ? (["guest_pass", "free_hour"] as const).map((k) => (
                <CustomersForm key={k} op="perk.use" back="app/memberships" locale={locale}>
                  <input type="hidden" name="customerId" value={found.customerId} /><input type="hidden" name="membershipId" value={found.membershipId} />
                  <input type="hidden" name="kind" value={k} /><input type="hidden" name="quantity" value="1" /><input type="hidden" name="from" value="desk" />
                  <input type="hidden" name="card" value={code} />
                  <button type="submit" className={smallBtn} disabled={(k === "guest_pass" ? found.guestsLeft : found.hoursLeft) < 1}>{t(`useOne.${k}`)}</button>
                </CustomersForm>
              )) : null}
              <Link className="text-sm underline-offset-4 hover:underline" href={`/${locale}/app/customers/${found.customerId}`}>{t("openProfile")}</Link>
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("plans")}</h2>
        {plans.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noPlans")}</p> : (
          <Table>
            <caption className="sr-only">{t("plans")}</caption>
            <THead><TR><TH>{t("plan")}</TH><TH>{t("price")}</TH><TH>{t("perksCol")}</TH><TH>{t("activeMembers")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {plans.map((p) => (
                <TR key={p.id} className={p.active ? undefined : "opacity-60"}>
                  <TD><span className="flex items-center gap-2"><span aria-hidden className="h-4 w-1.5 rounded-full" style={{ background: p.color ?? "var(--brand)" }} />
                    <span className="font-medium">{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn}</span></span></TD>
                  <TD>{p.priceMinor ? <><Amount minor={p.priceMinor} currency={p.currency} locale={locale} /> / {t(`period.${p.period}`)}</> : t("priceTbc")}</TD>
                  <TD className="text-sm">
                    {t("perkWindow", { days: p.windowDays })} · {t("perkHours", { n: p.hours })} · {t("perkGuests", { n: p.guests })}
                    {p.memberGames ? ` · ${t("perkGames")}` : ""}{p.partyPriority ? ` · ${t("perkParty")}` : ""}
                    {p.perksNote ? <span className="block text-xs text-muted-foreground">{p.perksNote}</span> : null}
                  </TD>
                  <TD className="tabular-nums">{p.members}</TD>
                  {manage ? <TD>
                    <CustomersForm op="plan.active" back="app/memberships" locale={locale}>
                      <input type="hidden" name="planId" value={p.id} /><input type="hidden" name="active" value={p.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{p.active ? t("retire") : t("reactivate")}</button>
                    </CustomersForm>
                  </TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        {manage ? (
          <CustomersForm op="plan.create" back="app/memberships" locale={locale} className="grid gap-3 border-t p-3" label={t("newPlan")}>
            <h3 className="font-medium">{t("newPlan")}</h3>
            <div className={formGrid}>
              <TextField id="p-en" name="nameEn" label={t("fields.nameEn")} required maxLength={60} />
              <TextField id="p-ar" name="nameAr" label={t("fields.nameAr")} maxLength={60} dir="rtl" />
              <Field label={t("periodLabel")} htmlFor="p-period"><Select id="p-period" name="period"><option value="monthly">{t("period.monthly")}</option><option value="yearly">{t("period.yearly")}</option></Select></Field>
              <TextField id="p-price" name="price" label={t("price")} hint={t("priceHint")} placeholder="0.00" dir="ltr" />
              <TextField id="p-window" name="windowDays" type="number" min={0} max={90} label={t("fields.windowDays")} required defaultValue={7} />
              <TextField id="p-hours" name="hours" type="number" min={0} max={100} label={t("fields.hours")} required defaultValue={0} />
              <TextField id="p-guests" name="guests" type="number" min={0} max={100} label={t("fields.guests")} required defaultValue={0} />
              <TextField id="p-color" name="color" type="color" label={t("fields.color")} defaultValue="#ffdd00" />
              <Field label={t("perkGames")} htmlFor="p-games"><span className="flex h-9 items-center"><input id="p-games" name="memberGames" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
              <Field label={t("perkParty")} htmlFor="p-party"><span className="flex h-9 items-center"><input id="p-party" name="partyPriority" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
              <TextField id="p-note" name="perksNote" label={t("fields.perksNote")} className="sm:col-span-2" maxLength={1000} />
            </div>
            <p className="text-xs text-muted-foreground">{t("discountNote")}</p>
            <div><button type="submit" className={submitBtn}>{t("createPlan")}</button></div>
          </CustomersForm>
        ) : null}
      </Panel>
    </div>
  );
}
