import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { CustomersForm } from "@/components/customers/form";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, formGrid, SportsStatus, smallBtn, submitBtn, TextField, dateOf } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { getCustomer, listPlans } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("title") };
}

export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const c = await getCustomer(actor, id);
  if (!c) notFound();
  const sp = await searchParams;
  const manage = can(actor, "customers.manage");
  const members = can(actor, "memberships.manage");
  const plans = members ? (await listPlans(actor)).filter((p) => p.active) : [];
  const back = `app/customers/${c.id}`;
  const today = businessDateOf(new Date());
  const hidden = <input type="hidden" name="customerId" value={c.id} />;
  const historyHref = (h: (typeof c.history)[number]) =>
    h.kind === "booking" ? null : h.kind === "game" ? `/${locale}/app/games/${h.refId}` : h.kind === "ticket" ? `/${locale}/app/events/${h.refId}` : `/${locale}/app/parties`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={c.name} subtitle={<><Link href={`/${locale}/app/customers`} className="underline-offset-4 hover:underline">{t("title")}</Link>{c.phone ? <> · <span dir="ltr">{c.phone}</span></> : null}</>}
        actions={<SportsStatus value={c.status} />} />
      <BookingNotice sp={sp} />

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("memberships")}</h2>
        {c.memberships.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noMembership")}</p> : (
          <ul className="divide-y">
            {c.memberships.map((m) => {
              const valid = m.status === "active" && today >= m.startsOn && today <= m.endsOn;
              const cards = c.cards.filter((k) => k.membershipId === m.id);
              return (
                <li key={m.id} className="grid gap-3 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span aria-hidden className="h-4 w-1.5 rounded-full" style={{ background: m.color ?? "var(--brand)" }} />
                    <span className="font-semibold">{locale === "ar" && m.planAr ? m.planAr : m.planEn}</span>
                    <span className="text-sm tabular-nums" dir="ltr">{m.startsOn} → {m.endsOn}</span>
                    <Badge dot tone={valid ? "success" : m.status === "cancelled" ? "danger" : "neutral"}>{valid ? t("valid") : m.status === "cancelled" ? t("cancelled") : t("notValidToday")}</Badge>
                    <Link className="ms-auto text-sm underline-offset-4 hover:underline" href={`/${locale}/app/memberships/card/${m.id}`}>{t("digitalCard")} <span className="font-mono text-xs" dir="ltr">{m.cardNumber}</span></Link>
                  </div>
                  {valid ? <p className="text-sm">{t("balance", { hours: m.hoursLeft, guests: m.guestsLeft })}</p> : null}
                  {cards.length ? (
                    <ul className="grid gap-1 text-sm">
                      {cards.map((k) => (
                        <li key={k.id} className="flex flex-wrap items-end gap-2">
                          <span>{t("nfcCard")} <span className="font-mono text-xs" dir="ltr">{k.uid}</span></span><SportsStatus value={k.status === "active" ? "active" : "void"} />
                          {k.reason ? <span className="text-xs text-muted-foreground">{k.reason}</span> : null}
                          {members && k.status === "active" ? (
                            <CustomersForm op="card.block" back={back} locale={locale} className="flex items-end gap-2">
                              {hidden}<input type="hidden" name="cardId" value={k.id} />
                              <TextField id={`kb-${k.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                              <button type="submit" className={smallBtn}>{t("blockCard")}</button>
                            </CustomersForm>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {members && valid ? (
                    <div className="flex flex-wrap items-end gap-4">
                      <CustomersForm op="card.link" back={back} locale={locale} className="flex items-end gap-2" label={t("linkCard")}>
                        {hidden}<input type="hidden" name="membershipId" value={m.id} />
                        <TextField id={`kl-${m.id}`} name="uid" label={t("tapCard")} required dir="ltr" maxLength={64} hint={t("tapCardHint")} />
                        <button type="submit" className={smallBtn}>{t("linkCard")}</button>
                      </CustomersForm>
                      <CustomersForm op="perk.use" back={back} locale={locale} className="flex items-end gap-2" label={t("usePerk")}>
                        {hidden}<input type="hidden" name="membershipId" value={m.id} />
                        <Field label={t("perk")} htmlFor={`pk-${m.id}`}>
                          <Select id={`pk-${m.id}`} name="kind"><option value="free_hour">{t("perkKind.free_hour")}</option><option value="guest_pass">{t("perkKind.guest_pass")}</option></Select>
                        </Field>
                        <TextField id={`pq-${m.id}`} name="quantity" type="number" min={1} max={10} label={t("fields.quantity")} required defaultValue={1} className="w-20" />
                        <TextField id={`pn-${m.id}`} name="note" label={t("fields.notes")} maxLength={300} />
                        <button type="submit" className={smallBtn}>{t("usePerk")}</button>
                      </CustomersForm>
                    </div>
                  ) : null}
                  {members && m.status === "active" ? (
                    <CustomersForm op="membership.cancel" back={back} locale={locale} className="flex items-end gap-2">
                      {hidden}<input type="hidden" name="membershipId" value={m.id} />
                      <TextField id={`mc-${m.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                      <button type="submit" className={dangerBtn}>{t("cancelMembership")}</button>
                    </CustomersForm>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {members && plans.length && c.status === "active" ? (
          <CustomersForm op="membership.issue" back={back} locale={locale} className="flex flex-wrap items-end gap-2 border-t p-3">
            {hidden}
            <Field label={t("plan")} htmlFor="mi-plan">
              <Select id="mi-plan" name="planId">{plans.map((p) => <option key={p.id} value={p.id}>{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn} · {t(`period.${p.period}`)}</option>)}</Select>
            </Field>
            <TextField id="mi-start" name="startsOn" type="date" label={t("startsOn")} required defaultValue={today} />
            <button type="submit" className={submitBtn}>{t("issue")}</button>
          </CustomersForm>
        ) : null}
        {members && plans.length === 0 ? <p className="border-t p-3 text-sm text-muted-foreground">{t("noPlans")} <Link className="underline" href={`/${locale}/app/memberships`}>{t("plans")}</Link></p> : null}
      </Panel>

      {c.usage.length ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("perkHistory")}</h2>
          <ul className="divide-y text-sm">
            {c.usage.map((u) => (
              <li key={u.id} className={u.voided ? "flex flex-wrap items-end gap-2 p-3 opacity-60" : "flex flex-wrap items-end gap-2 p-3"}>
                <span className="tabular-nums" dir="ltr">{u.usedOn}</span><span>{u.quantity} × {t(`perkKind.${u.kind}`)}</span>
                {u.note ? <span className="text-muted-foreground">{u.note}</span> : null}{u.voided ? <SportsStatus value="void" /> : null}
                {members && !u.voided ? (
                  <CustomersForm op="perk.void" back={back} locale={locale} className="ms-auto flex items-end gap-2">
                    {hidden}<input type="hidden" name="usageId" value={u.id} />
                    <TextField id={`uv-${u.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                    <button type="submit" className={smallBtn}>{t("undo")}</button>
                  </CustomersForm>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("history")}</h2>
        {c.history.length === 0 ? <div className="p-4"><EmptyState title={c.phone ? t("noHistory") : t("noPhone")} /></div> : (
          <Table>
            <caption className="sr-only">{t("history")}</caption>
            <THead><TR><TH>{t("fields.when")}</TH><TH>{t("fields.type")}</TH><TH>{t("fields.detail")}</TH><TH>{t("fields.status")}</TH></TR></THead>
            <TBody>
              {c.history.map((h, i) => {
                const href = historyHref(h);
                return (
                  <TR key={i}>
                    <TD dir="ltr" className="whitespace-nowrap">{dateOf(h.at, locale)}</TD>
                    <TD>{t(`historyKind.${h.kind}`)}</TD>
                    <TD>{href ? <Link className="underline-offset-4 hover:underline" href={href}>{h.label}</Link> : <span dir="ltr">{h.label}</span>}</TD>
                    <TD><SportsStatus value={h.status} /></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
        <p className="border-t p-3 text-xs text-muted-foreground">{t("historyNote")}</p>
      </Panel>

      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("edit")}</h2>
          <CustomersForm op="customer.update" back={back} locale={locale} className="grid gap-3">
            {hidden}
            <div className={formGrid}>
              <TextField id="e-name" name="fullName" label={t("fields.name")} required maxLength={120} defaultValue={c.name} />
              <TextField id="e-phone" name="phone" type="tel" label={t("fields.phone")} dir="ltr" defaultValue={c.phone ?? ""} />
              <TextField id="e-email" name="email" type="email" label={t("fields.email")} dir="ltr" defaultValue={c.email ?? ""} />
              <TextField id="e-dob" name="dob" type="date" label={t("fields.dob")} defaultValue={c.dob ?? ""} />
              <TextField id="e-notes" name="notes" label={t("fields.notes")} className="sm:col-span-3" maxLength={2000} defaultValue={c.notes ?? ""} />
              <Field label={t("fields.consent")} htmlFor="e-consent"><input id="e-consent" name="consent" type="checkbox" defaultChecked={c.consent} className="size-4 accent-[var(--brand)]" /></Field>
            </div>
            <div className="flex flex-wrap gap-2"><button type="submit" className={submitBtn}>{t("save")}</button></div>
          </CustomersForm>
          <CustomersForm op="customer.status" back={back} locale={locale} className="mt-3">
            {hidden}<input type="hidden" name="status" value={c.status === "active" ? "archived" : "active"} />
            <button type="submit" className={smallBtn}>{c.status === "active" ? t("archive") : t("restore")}</button>
          </CustomersForm>
        </Panel>
      ) : null}
    </div>
  );
}
