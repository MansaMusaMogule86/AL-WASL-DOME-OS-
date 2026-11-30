import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Amount, BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, SportsForm, SportsStatus, smallBtn, submitBtn, TextField, WhenCell } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { getGame } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.games"))("title") };
}

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const g = await getGame(actor, id);
  if (!g) notFound();
  const sp = await searchParams;
  const manage = can(actor, "sports.manage") && g.status !== "cancelled";
  const back = `app/games/${g.id}`;
  const confirmed = g.registrations.filter((r) => r.status === "registered" || r.status === "checked_in").length;

  const regAction = (regId: string, to: string, label: string, side?: string) => (
    <SportsForm op="game.registration" back={back} locale={locale}>
      <input type="hidden" name="gameId" value={g.id} />
      <input type="hidden" name="registrationId" value={regId} />
      <input type="hidden" name="to" value={to} />
      {side !== undefined ? <input type="hidden" name="side" value={side} /> : null}
      <button type="submit" className={smallBtn}>{label}</button>
    </SportsForm>
  );
  const gameAction = (to: string, label: string, needsReason = false) => (
    <SportsForm op="game.transition" back={back} locale={locale} className="flex items-end gap-2">
      <input type="hidden" name="gameId" value={g.id} />
      <input type="hidden" name="to" value={to} />
      {needsReason ? <TextField id={`reason-${to}`} name="reason" label={t("fields.reason")} required maxLength={500} /> : null}
      <button type="submit" className={to === "cancelled" ? dangerBtn : smallBtn}>{label}</button>
    </SportsForm>
  );

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={g.title} subtitle={<><Link href={`/${locale}/app/games`} className="underline-offset-4 hover:underline">{t("games.title")}</Link> · <span dir="ltr">{g.reference}</span></>}
        actions={<div className="flex items-center gap-2">{g.membersOnly ? <SportsStatus value="members_only" /> : null}<SportsStatus value={g.status} /></div>} />
      <BookingNotice sp={sp} />
      <Panel className="grid gap-2 p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <p><span className="block text-xs text-muted-foreground">{t("fields.when")}</span><WhenCell start={g.start} end={g.end} locale={locale} /></p>
        <p><span className="block text-xs text-muted-foreground">{t("fields.pitch")}</span>{locale === "ar" ? g.resourceAr : g.resourceEn}</p>
        <p><span className="block text-xs text-muted-foreground">{t("fields.players")}</span><span className="tabular-nums">{confirmed}/{g.capacity}</span> · {t(`format.${g.format}`)} · {t(`skill.${g.skill}`)}</p>
        <p><span className="block text-xs text-muted-foreground">{t("fields.feePerPlayer")}</span>{g.feeMinor ? <Amount minor={g.feeMinor} currency={g.currency} locale={locale} /> : "—"} <span className="text-xs text-muted-foreground">({t("moneyNotCollected")})</span></p>
        {g.organizerName ? <p><span className="block text-xs text-muted-foreground">{t("fields.organizer")}</span>{g.organizerName} <span dir="ltr">{g.organizerPhone}</span></p> : null}
        {g.cancellationReason ? <p className="sm:col-span-2"><span className="block text-xs text-muted-foreground">{t("fields.reason")}</span>{g.cancellationReason}</p> : null}
      </Panel>

      {manage && g.status === "open" ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("games.addPlayer")}</h2>
          <SportsForm op="game.register" back={back} locale={locale} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="gameId" value={g.id} />
            <TextField id="p-name" name="name" label={t("fields.playerName")} required maxLength={120} />
            <TextField id="p-phone" name="phone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
            <button type="submit" className={submitBtn}>{t("games.register")}</button>
          </SportsForm>
          <p className="mt-2 text-xs text-muted-foreground">{t("games.waitlistHint")}</p>
        </Panel>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("games.registrations")}</h2>
        {g.registrations.length === 0 ? <div className="p-4"><EmptyState title={t("games.noPlayers")} /></div> : (
          <Table>
            <caption className="sr-only">{t("games.registrations")}</caption>
            <THead><TR><TH>{t("fields.playerName")}</TH><TH>{t("fields.phone")}</TH><TH>{t("fields.side")}</TH><TH>{t("fields.status")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {g.registrations.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">{r.name}</TD>
                  <TD dir="ltr">{r.phone ?? "—"}</TD>
                  <TD>{r.side ?? "—"}</TD>
                  <TD><SportsStatus value={r.status} /></TD>
                  {manage ? (
                    <TD><div className="flex flex-wrap gap-1.5">
                      {r.status === "registered" ? regAction(r.id, "checked_in", t("games.checkIn")) : null}
                      {r.status === "checked_in" ? regAction(r.id, "registered", t("games.undoCheckIn")) : null}
                      {r.status === "registered" ? regAction(r.id, "no_show", t("games.noShow")) : null}
                      {(r.status === "registered" || r.status === "checked_in") ? <>{regAction(r.id, "side", "A", "A")}{regAction(r.id, "side", "B", "B")}</> : null}
                      {(r.status === "registered" || r.status === "waitlisted") ? regAction(r.id, "cancelled", t("games.removePlayer")) : null}
                    </div></TD>
                  ) : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>

      {manage ? (
        <Panel className="flex flex-wrap items-end gap-4 p-4">
          <SportsForm op="game.membersOnly" back={back} locale={locale}>
            <input type="hidden" name="gameId" value={g.id} /><input type="hidden" name="membersOnly" value={g.membersOnly ? "0" : "1"} />
            <button type="submit" className={smallBtn}>{g.membersOnly ? t("games.openToAll") : t("games.makeMembersOnly")}</button>
          </SportsForm>
          {g.status === "open" ? gameAction("closed", t("games.close")) : null}
          {g.status === "closed" ? gameAction("open", t("games.reopen")) : null}
          {gameAction("completed", t("games.complete"))}
          {gameAction("cancelled", t("games.cancel"), true)}
        </Panel>
      ) : null}
    </div>
  );
}
