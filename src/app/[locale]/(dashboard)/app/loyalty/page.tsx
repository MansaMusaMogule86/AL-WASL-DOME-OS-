import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EngagementForm, fmtWhen } from "@/components/engagement/engagement-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table, type StatusTone } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { customerLoyalty, customerOptions, loyaltyOverview } from "@/modules/engagement/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("engagement"))("loyaltyTitle") };
}

const TIER_TONE: Record<string, StatusTone> = { bronze: "neutral", silver: "info", gold: "brand" };
const nf = (n: number, locale: "en" | "ar") => new Intl.NumberFormat(locale === "ar" ? "ar-AE" : "en-GB").format(n);

/** Loyalty points (D-056): a points ledger per customer (not money), rewards and tiers from lifetime points. */
export default async function LoyaltyPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("engagement");
  const sp = await searchParams;
  const customerId = UUID_RE.test(one(sp.customer)) ? one(sp.customer) : undefined;
  const [o, customers, member] = await Promise.all([
    loyaltyOverview(actor), customerOptions(actor), customerId ? customerLoyalty(actor, customerId) : Promise.resolve(null),
  ]);
  const manage = can(actor, "loyalty.manage");
  const here = customerId ? `app/loyalty?customer=${customerId}` : "app/loyalty";
  const rewards = o.rewards.filter((r) => r.active);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="loyalty">
      <PageHeader title={t("loyaltyTitle")} subtitle={t("loyaltySubtitle")} />
      <BookingNotice sp={sp} />
      {!o.settings.enabled ? <p className="rounded-control border border-warning/40 bg-warning/10 p-2 text-sm">{t("loyaltyOff")}</p> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("pointsOutstanding")}>{nf(o.totals.points, locale)}</StatTile>
        <StatTile label={t("membersWithPoints")}>{nf(o.totals.members, locale)}</StatTile>
        <StatTile label={t("pointsRedeemed")}>{nf(o.totals.redeemed, locale)}</StatTile>
      </div>

      <Panel className="grid gap-4 p-3">
        <form method="get" action={`/${locale}/app/loyalty`} className="flex flex-wrap items-end gap-3" aria-label={t("findCustomer")}>
          <Field label={t("customer")} htmlFor="ly-customer">
            <Select id="ly-customer" name="customer" defaultValue={customerId ?? ""} required>
              <option value="" disabled>{t("chooseCustomer")}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
            </Select>
          </Field>
          <button type="submit" className={smallBtn}>{t("open")}</button>
        </form>

        {member ? (
          <div className="grid gap-4 border-t pt-3">
            <div className="flex flex-wrap items-center gap-4">
              <div className="grid gap-0.5">
                <span className="text-lg font-semibold">{member.name}</span>
                <span className="text-xs text-muted-foreground" dir="ltr">{member.phone ?? ""}</span>
              </div>
              <Badge tone={TIER_TONE[member.tier] ?? "neutral"} dot>{t(`tiers.${member.tier}`)}</Badge>
              <span className="text-2xl font-semibold tabular-nums">{nf(member.points, locale)} <span className="text-sm font-normal text-muted-foreground">{t("points")}</span></span>
              <span className="text-xs text-muted-foreground">{t("lifetime")}: {nf(member.lifetime, locale)}</span>
              <Link href={`/${locale}/app/customers/${member.customerId}`} className={smallBtn}>{t("profile")}</Link>
            </div>
            {manage ? (
              <div className="flex flex-wrap items-end gap-4">
                <EngagementForm op="loyalty.visit" back={here} locale={locale} label={t("addVisit")}>
                  <input type="hidden" name="customerId" value={member.customerId} />
                  <button type="submit" className={submitBtn}>{t("addVisit", { n: o.settings.pointsPerVisit })}</button>
                </EngagementForm>
                <EngagementForm op="loyalty.award" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("award")}>
                  <input type="hidden" name="customerId" value={member.customerId} />
                  <TextField id="aw-pts" name="points" type="number" min={1} max={100000} label={t("pointsLabel")} required defaultValue={50} />
                  <TextField id="aw-reason" name="reason" label={t("reason")} required maxLength={300} />
                  <button type="submit" className={smallBtn}>{t("award")}</button>
                </EngagementForm>
                {rewards.length ? (
                  <EngagementForm op="loyalty.redeem" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("redeem")}>
                    <input type="hidden" name="customerId" value={member.customerId} />
                    <Field label={t("reward")} htmlFor="rd-reward">
                      <Select id="rd-reward" name="rewardId">{rewards.map((r) => <option key={r.id} value={r.id} disabled={r.pointsCost > member.points}>
                        {(locale === "ar" && r.nameAr ? r.nameAr : r.nameEn)} · {nf(r.pointsCost, locale)} {t("points")}</option>)}</Select>
                    </Field>
                    <button type="submit" className={smallBtn}>{t("redeem")}</button>
                  </EngagementForm>
                ) : null}
                <MoreActions label={t("adjust")}>
                  <EngagementForm op="loyalty.adjust" back={here} locale={locale} className="flex flex-wrap items-end gap-2" label={t("adjust")}>
                    <input type="hidden" name="customerId" value={member.customerId} />
                    <TextField id="ad-pts" name="points" type="number" min={-100000} max={100000} label={t("pointsSigned")} required />
                    <TextField id="ad-reason" name="reason" label={t("reason")} required maxLength={500} />
                    <button type="submit" className={smallBtn}>{t("adjust")}</button>
                  </EngagementForm>
                </MoreActions>
              </div>
            ) : null}
            {member.entries.length ? (
              <Table>
                <caption className="sr-only">{t("history")}</caption>
                <THead><TR><TH>{t("when")}</TH><TH>{t("type")}</TH><TH>{t("reason")}</TH><TH className="text-end">{t("pointsLabel")}</TH></TR></THead>
                <TBody>{member.entries.map((e) => (
                  <TR key={e.id}><TD className="whitespace-nowrap">{fmtWhen(e.createdAt, locale)}</TD><TD>{t(`loyaltyKinds.${e.kind}`)}</TD><TD>{e.reason}</TD>
                    <TD className={e.points > 0 ? "text-end font-medium text-success tabular-nums" : "text-end font-medium tabular-nums"}>{e.points > 0 ? "+" : ""}{nf(e.points, locale)}</TD></TR>))}
                </TBody>
              </Table>
            ) : <p className="text-sm text-muted-foreground">{t("noPointsYet")}</p>}
          </div>
        ) : null}
      </Panel>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-2">
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("leaderboard")}</h2>
          {o.leaders.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noMembers")}</p> : (
            <Table>
              <caption className="sr-only">{t("leaderboard")}</caption>
              <THead><TR><TH>{t("customer")}</TH><TH>{t("tier")}</TH><TH className="text-end">{t("pointsLabel")}</TH></TR></THead>
              <TBody>{o.leaders.map((l) => (
                <TR key={l.customerId}><TD><Link className="underline-offset-2 hover:underline" href={`/${locale}/app/loyalty?customer=${l.customerId}`}>{l.name}</Link></TD>
                  <TD><Badge tone={TIER_TONE[l.tier] ?? "neutral"}>{t(`tiers.${l.tier}`)}</Badge></TD><TD className="text-end tabular-nums">{nf(l.points, locale)}</TD></TR>))}
              </TBody>
            </Table>
          )}
        </Panel>
        <Panel>
          <h2 className="border-b p-3 font-medium">{t("rewards")}</h2>
          {o.rewards.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noRewards")}</p> : (
            <Table>
              <caption className="sr-only">{t("rewards")}</caption>
              <THead><TR><TH>{t("reward")}</TH><TH className="text-end">{t("cost")}</TH><TH className="text-end">{t("redeemedCount")}</TH>{manage ? <TH><span className="sr-only">{t("actions")}</span></TH> : null}</TR></THead>
              <TBody>{o.rewards.map((r) => (
                <TR key={r.id} className={r.active ? undefined : "opacity-60"}>
                  <TD className="font-medium">{locale === "ar" && r.nameAr ? r.nameAr : r.nameEn}{r.description ? <span className="block text-xs font-normal text-muted-foreground">{r.description}</span> : null}</TD>
                  <TD className="text-end tabular-nums">{nf(r.pointsCost, locale)}</TD><TD className="text-end tabular-nums">{r.redeemed}</TD>
                  {manage ? <TD><EngagementForm op="reward.active" back="app/loyalty" locale={locale}>
                    <input type="hidden" name="rewardId" value={r.id} /><input type="hidden" name="active" value={r.active ? "0" : "1"} />
                    <button type="submit" className={smallBtn}>{r.active ? t("retire") : t("reactivate")}</button></EngagementForm></TD> : null}
                </TR>))}
              </TBody>
            </Table>
          )}
          {manage ? (
            <EngagementForm op="reward.create" back="app/loyalty" locale={locale} className="grid gap-3 border-t p-3" label={t("newReward")}>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField id="rw-en" name="nameEn" label={t("nameEn")} required maxLength={80} />
                <TextField id="rw-ar" name="nameAr" label={t("nameAr")} maxLength={80} dir="rtl" />
                <TextField id="rw-cost" name="pointsCost" type="number" min={1} max={1000000} label={t("cost")} required defaultValue={200} />
                <TextField id="rw-desc" name="description" label={t("description")} maxLength={500} />
              </div>
              <div><button type="submit" className={smallBtn}>{t("newReward")}</button></div>
            </EngagementForm>
          ) : null}
        </Panel>
      </div>

      {manage ? (
        <Panel>
          <EngagementForm op="loyalty.settings" back="app/loyalty" locale={locale} className="grid gap-3 p-3" label={t("settings")}>
            <h2 className="font-medium">{t("settings")}</h2>
            <div className={formGrid}>
              <TextField id="ls-visit" name="pointsPerVisit" type="number" min={0} max={1000} label={t("pointsPerVisit")} required defaultValue={o.settings.pointsPerVisit} />
              <TextField id="ls-silver" name="silverAt" type="number" min={1} label={t("silverAt")} required defaultValue={o.settings.silverAt} />
              <TextField id="ls-gold" name="goldAt" type="number" min={2} label={t("goldAt")} required defaultValue={o.settings.goldAt} />
              <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={o.settings.enabled} className="size-4" /> {t("enabled")}</label>
            </div>
            <div><button type="submit" className={smallBtn}>{t("saveSettings")}</button></div>
          </EngagementForm>
        </Panel>
      ) : null}
      <p className="text-xs text-muted-foreground">{t("loyaltyFootnote")}</p>
    </div>
  );
}
