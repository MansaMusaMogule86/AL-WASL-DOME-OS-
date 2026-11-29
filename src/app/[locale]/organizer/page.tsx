import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, formGrid, ResourceSelect, SportsStatus, smallBtn, submitBtn, TextField, WhenCell } from "@/components/sports/sports-ui";
import { Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { addDays, businessDateOf } from "@/lib/dates";
import { organizerAction } from "@/modules/organizer/server/actions";
import { requireOrganizer } from "@/modules/organizer/server/auth";
import { myGames, myRequests, organizerResources } from "@/modules/organizer/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("organizer"))("title") };
}

export default async function OrganizerHome({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const o = await requireOrganizer(locale);
  const t = await getTranslations("organizer");
  const ts = await getTranslations("sports");
  const sp = await searchParams;
  const [resources, requests, games] = await Promise.all([organizerResources(o), myRequests(o), myGames(o)]);

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <BookingNotice sp={sp} />
      <Panel className="p-4">
        <h2 className="mb-1 font-semibold">{t("requestTitle")}</h2>
        <p className="mb-3 text-sm text-muted-foreground">{t("requestHint")}</p>
        <form action={organizerAction} className="grid gap-3" aria-label={t("requestTitle")}>
          <input type="hidden" name="locale" value={locale} /><input type="hidden" name="back" value="organizer" />
          <input type="hidden" name="op" value="request.create" />
          <div className={formGrid}>
            <TextField id="o-title" name="title" label={ts("fields.title")} required maxLength={120} />
            <ResourceSelect id="o-res" resources={resources} locale={locale} label={ts("fields.pitch")} />
            <TextField id="o-date" name="date" type="date" label={ts("fields.date")} required defaultValue={addDays(businessDateOf(new Date()), 1)} />
            <div className="grid grid-cols-2 gap-2">
              <TextField id="o-start" name="startTime" type="time" step={1800} label={ts("fields.start")} required defaultValue="20:00" />
              <TextField id="o-end" name="endTime" type="time" step={1800} label={ts("fields.end")} required defaultValue="21:00" />
            </div>
            <EnumSelect id="o-format" name="format" label={ts("fields.format")} values={["5v5", "6v6", "7v7", "9v9", "other"]} ns="sports.format" defaultValue="6v6" />
            <TextField id="o-cap" name="capacity" type="number" min={2} max={40} label={ts("fields.capacity")} required defaultValue={12} />
            <TextField id="o-fee" name="fee" label={ts("fields.feePerPlayer")} hint={ts("moneyNotCollected")} placeholder="0.00" dir="ltr" />
            <TextField id="o-notes" name="notes" label={ts("fields.notes")} maxLength={2000} />
          </div>
          <div><button type="submit" className={submitBtn}>{t("sendRequest")}</button></div>
        </form>
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("myRequests")}</h2>
        {requests.length === 0 ? <div className="p-4"><EmptyState title={t("noRequests")} /></div> : (
          <Table>
            <caption className="sr-only">{t("myRequests")}</caption>
            <THead><TR><TH>{ts("fields.title")}</TH><TH>{ts("fields.when")}</TH><TH>{ts("fields.pitch")}</TH><TH>{ts("fields.status")}</TH><TH>{ts("actions")}</TH></TR></THead>
            <TBody>
              {requests.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">{r.title}</TD>
                  <TD><WhenCell start={r.start} end={r.end} locale={locale} /></TD>
                  <TD>{locale === "ar" ? r.resourceAr : r.resourceEn}</TD>
                  <TD><Badge dot tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : r.status === "pending" ? "warning" : "neutral"}>{t(`requestStatus.${r.status}`)}</Badge>{r.reason ? <span className="block text-xs text-muted-foreground">{r.reason}</span> : null}</TD>
                  <TD>
                    {r.status === "pending" ? (
                      <form action={organizerAction}>
                        <input type="hidden" name="locale" value={locale} /><input type="hidden" name="back" value="organizer" />
                        <input type="hidden" name="op" value="request.withdraw" /><input type="hidden" name="requestId" value={r.id} />
                        <button type="submit" className={smallBtn}>{t("withdraw")}</button>
                      </form>
                    ) : r.gameId ? <Link className="underline-offset-4 hover:underline" href={`/${locale}/organizer/games/${r.gameId}`}>{t("openGame")}</Link> : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("myGames")}</h2>
        {games.length === 0 ? <div className="p-4"><EmptyState title={t("noGames")} /></div> : (
          <ul className="divide-y">
            {games.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 p-3">
                <Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/organizer/games/${g.id}`}>{g.title}</Link>
                <WhenCell start={g.start} end={g.end} locale={locale} />
                <span className="text-sm text-muted-foreground">{locale === "ar" ? g.resourceAr : g.resourceEn}</span>
                <span className="tabular-nums text-sm">{g.taken}/{g.capacity}{g.waiting ? ` +${g.waiting}` : ""}</span>
                <SportsStatus value={g.status} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
