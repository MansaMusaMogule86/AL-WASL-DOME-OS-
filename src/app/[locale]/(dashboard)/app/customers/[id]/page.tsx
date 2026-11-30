import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { CustomersForm } from "@/components/customers/form";
import { MoreActions } from "@/components/shared/more-actions";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, formGrid, SportsStatus, smallBtn, submitBtn, TextField, dateOf } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { getCustomer, listPackageProducts, listPlans } from "@/modules/customers/server/queries";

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
  const products = members ? (await listPackageProducts(actor)).filter((p) => p.active) : [];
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
                            <MoreActions label={t("blockCard")}>
                              <CustomersForm op="card.block" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                                {hidden}<input type="hidden" name="cardId" value={k.id} />
                                <TextField id={`kb-${k.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                                <button type="submit" className={smallBtn}>{t("blockCard")}</button>
                              </CustomersForm>
                            </MoreActions>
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
                    <MoreActions label={t("cancelMembership")}>
                      <CustomersForm op="membership.cancel" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                        {hidden}<input type="hidden" name="membershipId" value={m.id} />
                        <TextField id={`mc-${m.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                        <button type="submit" className={dangerBtn}>{t("cancelMembership")}</button>
                      </CustomersForm>
                    </MoreActions>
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

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("packages")}</h2>
        {c.packages.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noPackages")}</p> : (
          <ul className="divide-y">
            {c.packages.map((p) => {
              const valid = p.status === "active" && today >= p.startsOn && today <= p.expiresOn;
              const reds = c.redemptions.filter((r) => r.packageId === p.id);
              return (
                <li key={p.id} className="grid gap-2 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn}</span>
                    <span className="text-sm tabular-nums">{t("sessionsLeft", { left: p.remaining, total: p.total })}</span>
                    <span className="text-sm tabular-nums" dir="ltr">{p.startsOn} → {p.expiresOn}</span>
                    <Badge dot tone={valid ? "success" : p.status === "cancelled" ? "danger" : "neutral"}>{valid ? t("valid") : p.status === "cancelled" ? t("cancelled") : t("notValidToday")}</Badge>
                  </div>
                  {members && valid && p.remaining > 0 ? (
                    <CustomersForm op="package.redeem" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("redeem")}>
                      {hidden}<input type="hidden" name="packageId" value={p.id} />
                      <TextField id={`rq-${p.id}`} name="quantity" type="number" min={1} max={20} label={t("fields.quantity")} required defaultValue={1} className="w-20" />
                      <TextField id={`rn-${p.id}`} name="note" label={t("fields.notes")} maxLength={300} />
                      <button type="submit" className={smallBtn}>{t("redeem")}</button>
                    </CustomersForm>
                  ) : null}
                  {reds.length ? (
                    <ul className="grid gap-1 text-sm">
                      {reds.map((r) => (
                        <li key={r.id} className={r.voided ? "flex flex-wrap items-start gap-2 opacity-60" : "flex flex-wrap items-start gap-2"}>
                          <span dir="ltr" className="tabular-nums">{r.on}</span><span>−{r.quantity}</span>{r.note ? <span className="text-muted-foreground">{r.note}</span> : null}
                          {r.voided ? <SportsStatus value="void" /> : members ? (
                            <MoreActions label={t("undo")}>
                              <CustomersForm op="package.void" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                                {hidden}<input type="hidden" name="redemptionId" value={r.id} />
                                <TextField id={`rv-${r.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                                <button type="submit" className={smallBtn}>{t("undo")}</button>
                              </CustomersForm>
                            </MoreActions>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {members && p.status === "active" ? (
                    <MoreActions label={t("cancelPackage")}>
                      <CustomersForm op="package.cancel" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                        {hidden}<input type="hidden" name="packageId" value={p.id} />
                        <TextField id={`pc-${p.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                        <button type="submit" className={dangerBtn}>{t("cancelPackage")}</button>
                      </CustomersForm>
                    </MoreActions>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {members && products.length && c.status === "active" ? (
          <CustomersForm op="package.sell" back={back} locale={locale} className="flex flex-wrap items-end gap-2 border-t p-3" label={t("sellPackage")}>
            {hidden}
            <Field label={t("package")} htmlFor="ps-product">
              <Select id="ps-product" name="productId">{products.map((p) => <option key={p.id} value={p.id}>{locale === "ar" && p.nameAr ? p.nameAr : p.nameEn} · {t("sessionsCount", { n: p.sessions })}</option>)}</Select>
            </Field>
            <TextField id="ps-start" name="startsOn" type="date" label={t("startsOn")} required defaultValue={today} />
            <button type="submit" className={submitBtn}>{t("sellPackage")}</button>
          </CustomersForm>
        ) : null}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("family")}</h2>
        {c.family.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noFamily")}</p> : (
          <ul className="divide-y text-sm">
            {c.family.map((f) => (
              <li key={f.id} className={f.active ? "flex flex-wrap items-center gap-2 p-3" : "flex flex-wrap items-center gap-2 p-3 opacity-60"}>
                <span className="text-muted-foreground">{f.side === "dependent" ? t("familyChild") : t(`relation.${f.relation}`)}</span>
                <Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/customers/${f.otherId}`}>{f.name}</Link>
                {f.phone ? <span dir="ltr" className="text-muted-foreground">{f.phone}</span> : null}
                {f.canPickUp && f.side === "guardian" ? <Badge tone="info">{t("canPickUp")}</Badge> : null}
                {manage ? (
                  <CustomersForm op="guardian.active" back={back} locale={locale} className="ms-auto">
                    {hidden}<input type="hidden" name="linkId" value={f.id} /><input type="hidden" name="active" value={f.active ? "0" : "1"} />
                    <button type="submit" className={smallBtn}>{f.active ? t("unlink") : t("relink")}</button>
                  </CustomersForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {manage ? (
          <CustomersForm op="guardian.add" back={back} locale={locale} className="flex flex-wrap items-end gap-2 border-t p-3" label={t("addFamily")}>
            {hidden}
            <Field label={t("thisCustomerIs")} htmlFor="fg-role">
              <Select id="fg-role" name="role"><option value="dependent">{t("roleGuardianOf")}</option><option value="guardian">{t("roleChildOf")}</option></Select>
            </Field>
            <TextField id="fg-phone" name="otherPhone" type="tel" label={t("otherPhone")} required dir="ltr" placeholder="+9715…" />
            <Field label={t("relationLabel")} htmlFor="fg-rel">
              <Select id="fg-rel" name="relation"><option value="parent">{t("relation.parent")}</option><option value="guardian">{t("relation.guardian")}</option><option value="other">{t("relation.other")}</option></Select>
            </Field>
            <Field label={t("canPickUp")} htmlFor="fg-pick"><span className="flex h-9 items-center"><input id="fg-pick" name="canPickUp" type="checkbox" defaultChecked className="size-4 accent-[var(--brand)]" /></span></Field>
            <button type="submit" className={smallBtn}>{t("addFamily")}</button>
          </CustomersForm>
        ) : null}
      </Panel>

      {c.usage.length ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("perkHistory")}</h2>
          <ul className="divide-y text-sm">
            {c.usage.map((u) => (
              <li key={u.id} className={u.voided ? "flex flex-wrap items-start gap-2 p-3 opacity-60" : "flex flex-wrap items-start gap-2 p-3"}>
                <span className="tabular-nums" dir="ltr">{u.usedOn}</span><span>{u.quantity} × {t(`perkKind.${u.kind}`)}</span>
                {u.note ? <span className="text-muted-foreground">{u.note}</span> : null}{u.voided ? <SportsStatus value="void" /> : null}
                {members && !u.voided ? (
                  <div className="ms-auto">
                    <MoreActions label={t("undo")}>
                      <CustomersForm op="perk.void" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
                        {hidden}<input type="hidden" name="usageId" value={u.id} />
                        <TextField id={`uv-${u.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                        <button type="submit" className={smallBtn}>{t("undo")}</button>
                      </CustomersForm>
                    </MoreActions>
                  </div>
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
              <Field label={t("fields.consent")} htmlFor="e-consent"><span className="flex h-9 items-center"><input id="e-consent" name="consent" type="checkbox" defaultChecked={c.consent} className="size-4 accent-[var(--brand)]" /></span></Field>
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
