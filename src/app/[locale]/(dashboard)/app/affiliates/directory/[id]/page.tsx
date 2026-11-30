import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { AFFILIATE_TONE, AffiliateForm, fmtDate } from "@/components/affiliates/affiliate-ui";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EnumSelect, formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { AFFILIATE_CATEGORIES, AFFILIATE_STATUSES, PAYOUT_METHODS } from "@/modules/affiliates/constants";
import { getAffiliate } from "@/modules/affiliates/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("affiliates"))("directoryTitle") };
}

export default async function AffiliateDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "affiliates.read");
  const t = await getTranslations("affiliates");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const a = await getAffiliate(actor, id);
  if (!a) notFound();
  const sp = await searchParams;
  const manage = can(actor, "affiliates.manage");
  const here = `app/affiliates/directory/${a.id}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="affiliate-detail">
      <PageHeader title={a.displayName} subtitle={`${t(`categories.${a.category}`)} · ${t("joined")} ${fmtDate(a.joinedOn, locale)}`}
        actions={<><Badge tone={AFFILIATE_TONE[a.status] ?? "neutral"} dot>{t(`statuses.${a.status}`)}</Badge>
          <Link href={`/${locale}/app/affiliates/directory`} className={smallBtn}>{t("backToDirectory")}</Link></>} />
      <BookingNotice sp={sp} />

      <Panel className="grid gap-2 p-3 text-sm sm:grid-cols-3">
        <div><span className="block text-xs text-muted-foreground">{t("contactName")}</span>{a.contactName ?? "—"}</div>
        <div><span className="block text-xs text-muted-foreground">{t("phone")}</span><span dir="ltr">{a.phone ?? "—"}</span></div>
        <div><span className="block text-xs text-muted-foreground">{t("email")}</span><span dir="ltr">{a.email ?? "—"}</span></div>
        <div><span className="block text-xs text-muted-foreground">{t("payoutMethod")}</span>{t(`payoutMethods.${a.payoutMethod}`)}</div>
        <div className="sm:col-span-2"><span className="block text-xs text-muted-foreground">{t("notes")}</span>{a.notes ?? "—"}</div>
      </Panel>

      {manage ? (
        <>
          <Panel>
            <AffiliateForm op="affiliate.update" back={here} locale={locale} className="grid gap-3 p-3" label={t("edit")}>
              <h2 className="font-medium">{t("edit")}</h2>
              <input type="hidden" name="affiliateId" value={a.id} />
              <div className={formGrid}>
                <TextField id="ea-name" name="displayName" label={t("name")} required maxLength={120} defaultValue={a.displayName} />
                <EnumSelect id="ea-cat" name="category" label={t("category")} values={AFFILIATE_CATEGORIES} ns="affiliates.categories" defaultValue={a.category} />
                <TextField id="ea-contact" name="contactName" label={t("contactName")} maxLength={120} defaultValue={a.contactName ?? ""} />
                <TextField id="ea-phone" name="phone" label={t("phone")} dir="ltr" maxLength={20} defaultValue={a.phone ?? ""} />
                <TextField id="ea-email" name="email" type="email" label={t("email")} dir="ltr" maxLength={254} defaultValue={a.email ?? ""} />
                <EnumSelect id="ea-payout" name="payoutMethod" label={t("payoutMethod")} values={PAYOUT_METHODS} ns="affiliates.payoutMethods" defaultValue={a.payoutMethod} />
                <TextField id="ea-notes" name="notes" label={t("notes")} maxLength={2000} className="sm:col-span-2" defaultValue={a.notes ?? ""} />
              </div>
              <div><button type="submit" className={submitBtn}>{t("save")}</button></div>
            </AffiliateForm>
          </Panel>
          <Panel className="flex flex-wrap items-center gap-2 p-3">
            <span className="me-2 text-sm font-medium">{t("changeStatus")}</span>
            {AFFILIATE_STATUSES.filter((s) => s !== a.status).map((s) => (
              <AffiliateForm key={s} op="affiliate.status" back={here} locale={locale}>
                <input type="hidden" name="affiliateId" value={a.id} /><input type="hidden" name="status" value={s} />
                <button type="submit" className={smallBtn}>{t(`setStatus.${s}`)}</button>
              </AffiliateForm>
            ))}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
