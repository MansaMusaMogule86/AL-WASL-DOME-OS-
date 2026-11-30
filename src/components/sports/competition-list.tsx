import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { BookingNotice, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, formGrid, SportsForm, SportsStatus, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { can, type StaffActor } from "@/lib/auth/actor";
import { listCompetitions } from "@/modules/sports/server/queries";

/** Leagues and tournaments (knockouts) share one model; the two pages differ only by format. */
export async function CompetitionList({ actor, locale, format, sp }: {
  actor: StaffActor; locale: "en" | "ar"; format: "league" | "knockout"; sp: Search;
}) {
  const t = await getTranslations("sports");
  const key = format === "league" ? "leagues" : "tournaments";
  const back = `app/${key}`;
  const rows = await listCompetitions(actor, format === "league" ? ["league"] : ["knockout", "group_knockout"]);
  const manage = can(actor, "sports.manage");
  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour={`sports-${key}`}>
      <PageHeader title={t(`${key}.title`)} subtitle={t(`${key}.subtitle`)} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t(`${key}.new`)}</h2>
          <SportsForm op="competition.create" back={back} locale={locale} className="grid gap-3">
            {format === "league" ? <input type="hidden" name="format" value="league" /> : null}
            <div className={formGrid}>
              {format === "knockout" ? (
                <EnumSelect id="c-format" name="format" label={t("fields.competitionFormat")} values={["knockout", "group_knockout"]} ns="sports.competitionFormat" />
              ) : null}
              <TextField id="c-name" name="name" label={t("fields.name")} required maxLength={120} />
              <TextField id="c-season" name="season" label={t("fields.season")} maxLength={40} placeholder="2026/27" />
              <TextField id="c-start" name="startsOn" type="date" label={t("fields.startsOn")} />
              <TextField id="c-end" name="endsOn" type="date" label={t("fields.endsOn")} />
              <TextField id="c-max" name="maxTeams" type="number" min={2} max={64} label={t("fields.maxTeams")} required defaultValue={format === "league" ? 10 : 16} />
              <TextField id="c-min" name="matchMinutes" type="number" min={30} max={180} step={30} label={t("fields.matchMinutes")} required defaultValue={60} />
              <TextField id="c-fee" name="entryFee" label={t("fields.entryFee")} hint={t("moneyNotCollected")} placeholder="0.00" dir="ltr" />
              {format === "league" ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <TextField id="c-pw" name="pointsWin" type="number" min={0} max={10} label={t("fields.pointsWin")} defaultValue={3} />
                    <TextField id="c-pd" name="pointsDraw" type="number" min={0} max={10} label={t("fields.pointsDraw")} defaultValue={1} />
                    <TextField id="c-pl" name="pointsLoss" type="number" min={0} max={10} label={t("fields.pointsLoss")} defaultValue={0} />
                  </div>
                  <Field label={t("fields.doubleRound")} htmlFor="c-double"><span className="flex h-9 items-center"><input id="c-double" name="doubleRound" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
                </>
              ) : (
                <>
                  <TextField id="c-groups" name="groupCount" type="number" min={2} max={8} label={t("fields.groupCount")} hint={t("fields.groupCountHint")} />
                  <TextField id="c-adv" name="advancePerGroup" type="number" min={1} max={2} label={t("fields.advancePerGroup")} defaultValue={2} />
                  <input type="hidden" name="pointsWin" value="3" /><input type="hidden" name="pointsDraw" value="1" />
                  <input type="hidden" name="pointsLoss" value="0" />
                </>
              )}
            </div>
            <div><button type="submit" className={submitBtn}>{t(`${key}.create`)}</button></div>
          </SportsForm>
        </Panel>
      ) : null}
      <Panel>
        {rows.length === 0 ? <div className="p-4"><EmptyState title={t(`${key}.empty`)} /></div> : (
          <Table>
            <caption className="sr-only">{t(`${key}.title`)}</caption>
            <THead><TR><TH>{t("fields.name")}</TH><TH>{t("fields.season")}</TH><TH>{t("fields.teams")}</TH><TH>{t("fields.progress")}</TH><TH>{t("fields.status")}</TH></TR></THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/competitions/${c.id}`}>{c.name}</Link></TD>
                  <TD>{c.season ?? "—"}{format === "knockout" ? <span className="block text-xs text-muted-foreground">{t(`competitionFormat.${c.format}`)}</span> : null}</TD>
                  <TD className="tabular-nums">{c.teams}</TD>
                  <TD className="tabular-nums">{c.matches ? `${c.played}/${c.matches}` : "—"}</TD>
                  <TD><SportsStatus value={c.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
