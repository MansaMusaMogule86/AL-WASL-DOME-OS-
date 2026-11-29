import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, ResourceSelect, SportsForm, SportsStatus, smallBtn, submitBtn, TextField, dateOf, timeOf } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { getCompetition, listTeams, resourceOptions, type MatchRow } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports"))("competition") };
}

type Comp = NonNullable<Awaited<ReturnType<typeof getCompetition>>>;

export default async function CompetitionPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const c = await getCompetition(actor, id);
  if (!c) notFound();
  const sp = await searchParams;
  const manage = can(actor, "sports.manage");
  const back = `app/competitions/${c.id}`;
  const listKey = c.format === "league" ? "leagues" : "tournaments";
  const [teams, resources] = manage ? await Promise.all([listTeams(actor), resourceOptions(actor)]) : [[], []];
  const entered = new Set(c.entries.filter((e) => e.status === "registered").map((e) => e.teamId));
  const koRounds = [...new Set(c.matches.filter((m) => m.stage === "knockout").map((m) => m.round))];
  const lastKo = koRounds.at(-1) ?? 0;
  const groups = [...new Set(c.standings.map((s) => s.group).filter((g): g is string => !!g))].sort();
  const hasKnockout = koRounds.length > 0;
  const groupStageDone = c.format === "group_knockout" && c.matches.length > 0
    && c.matches.filter((m) => m.stage === "group").every((m) => m.status === "completed" || m.status === "cancelled");
  const today = businessDateOf(new Date());
  const teamName = (tid: string | null) => c.entries.find((e) => e.teamId === tid)?.name ?? t("tbd");

  const roundLabel = (m: MatchRow) => {
    if (m.stage !== "knockout") return c.format === "group_knockout" ? t("groupRound", { n: m.round }) : t("round", { n: m.round });
    const fromEnd = lastKo - m.round;
    return fromEnd === 0 ? t("final") : fromEnd === 1 ? t("semiFinal") : fromEnd === 2 ? t("quarterFinal") : t("knockoutRound", { n: m.round });
  };
  const sections = [...new Map(c.matches.map((m) => [`${m.stage}-${m.round}`, m])).values()];

  const eventsBlock = (m: MatchRow) => {
    if (m.isBye || !m.homeId || !m.awayId) return null;
    const canRecord = manage && (c.status === "in_progress" || c.status === "completed") && m.status !== "cancelled";
    return (
      <div className="grid gap-2">
        {m.events.length ? (
          <ul className="flex flex-wrap gap-1.5 text-xs" aria-label={t("matchEvents")}>
            {m.events.map((e) => (
              <li key={e.id} className="flex items-center gap-1 rounded-control border px-2 py-0.5">
                <span aria-hidden>{e.kind === "goal" ? "⚽" : e.kind === "own_goal" ? "⚽↩" : e.kind === "assist" ? "🅰" : e.kind === "yellow" ? "🟨" : "🟥"}</span>
                <span>{e.player}</span>
                <span className="text-muted-foreground">{t(`eventKindShort.${e.kind}`)}{e.minute != null ? ` ${e.minute}'` : ""} · {teamName(e.teamId)}</span>
                {canRecord ? (
                  <SportsForm op="match.eventRemove" back={back} locale={locale}>
                    <input type="hidden" name="competitionId" value={c.id} /><input type="hidden" name="eventId" value={e.id} />
                    <button type="submit" className="ms-1 text-muted-foreground hover:text-danger" aria-label={t("removeEvent", { player: e.player })}>×</button>
                  </SportsForm>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {canRecord ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted-foreground">{t("addEvent")}</summary>
            <SportsForm op="match.event" back={back} locale={locale} className="mt-2 flex flex-wrap items-end gap-2" label={t("addEvent")}>
              <input type="hidden" name="competitionId" value={c.id} /><input type="hidden" name="matchId" value={m.id} />
              <Field label={t("fields.teamName")} htmlFor={`et-${m.id}`}>
                <Select id={`et-${m.id}`} name="teamId">
                  <option value={m.homeId}>{m.homeName}</option><option value={m.awayId}>{m.awayName}</option>
                </Select>
              </Field>
              <Field label={t("fields.player")} htmlFor={`ep-${m.id}`}>
                <Select id={`ep-${m.id}`} name="memberId">
                  <option value="">{t("playerNotListed")}</option>
                  {c.rosters.filter((r) => r.teamId === m.homeId || r.teamId === m.awayId).map((r) => (
                    <option key={r.id} value={r.id}>{r.shirt != null ? `#${r.shirt} ` : ""}{r.name} · {teamName(r.teamId)}</option>
                  ))}
                </Select>
              </Field>
              <TextField id={`en-${m.id}`} name="playerName" label={t("fields.playerNameIfNotListed")} maxLength={120} />
              <Field label={t("fields.eventKind")} htmlFor={`ek-${m.id}`}>
                <Select id={`ek-${m.id}`} name="kind">
                  {["goal", "assist", "yellow", "red", "own_goal"].map((k) => <option key={k} value={k}>{t(`eventKindShort.${k}`)}</option>)}
                </Select>
              </Field>
              <TextField id={`em-${m.id}`} name="minute" type="number" min={0} max={130} label={t("fields.minute")} className="w-20" />
              <button type="submit" className={smallBtn}>{t("record")}</button>
            </SportsForm>
          </details>
        ) : null}
      </div>
    );
  };

  const matchRow = (m: MatchRow) => {
    const playable = manage && c.status === "in_progress" && !m.isBye && m.status !== "cancelled";
    const lockedGroup = m.stage === "group" && hasKnockout;
    const score = m.homeScore != null ? `${m.homeScore} – ${m.awayScore}${m.homePen != null ? ` (${m.homePen}–${m.awayPen} ${t("pens")})` : ""}` : null;
    return (
      <li key={m.id} className="grid gap-2 border-b p-3 last:border-b-0">
        <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid gap-1">
            <p className="flex flex-wrap items-center gap-2">
              {m.group ? <span className="rounded-control border px-1.5 text-xs text-muted-foreground">{t("group", { g: m.group })}</span> : null}
              <span className={m.winnerId && m.winnerId === m.homeId ? "font-semibold" : undefined}>{m.homeName ?? t("tbd")}</span>
              <span className="tabular-nums text-muted-foreground" dir="ltr">{m.isBye ? t("bye") : score ?? t("vs")}</span>
              <span className={m.winnerId && m.winnerId === m.awayId ? "font-semibold" : undefined}>{m.isBye ? "" : (m.awayName ?? t("tbd"))}</span>
              <SportsStatus value={m.isBye ? "completed" : m.status} />
            </p>
            {m.scheduledAt ? (
              <p className="text-xs text-muted-foreground"><span dir="ltr">{dateOf(m.scheduledAt, locale)} · {timeOf(m.scheduledAt, locale)}</span> · {locale === "ar" ? m.resourceAr : m.resourceEn}</p>
            ) : null}
          </div>
          {playable && !lockedGroup ? (
            <div className="flex flex-wrap items-end gap-3">
              {m.status !== "completed" ? (
                <SportsForm op="match.schedule" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("schedule")}>
                  <input type="hidden" name="competitionId" value={c.id} /><input type="hidden" name="matchId" value={m.id} />
                  <ResourceSelect id={`r-${m.id}`} resources={resources} locale={locale} label={t("fields.pitch")} />
                  <TextField id={`d-${m.id}`} name="date" type="date" label={t("fields.date")} required defaultValue={today} />
                  <TextField id={`s-${m.id}`} name="startTime" type="time" step={1800} label={t("fields.start")} required defaultValue="19:00" />
                  <button type="submit" className={smallBtn}>{m.scheduledAt ? t("reschedule") : t("schedule")}</button>
                </SportsForm>
              ) : null}
              {m.homeId && m.awayId ? (
                <SportsForm op="match.result" back={back} locale={locale} className="flex flex-wrap items-end gap-2" label={t("result")}>
                  <input type="hidden" name="competitionId" value={c.id} /><input type="hidden" name="matchId" value={m.id} />
                  <TextField id={`h-${m.id}`} name="home" type="number" min={0} max={99} label={t("homeGoals")} required className="w-20" defaultValue={m.homeScore ?? undefined} />
                  <TextField id={`a-${m.id}`} name="away" type="number" min={0} max={99} label={t("awayGoals")} required className="w-20" defaultValue={m.awayScore ?? undefined} />
                  {m.stage === "knockout" ? <>
                    <TextField id={`hp-${m.id}`} name="homePen" type="number" min={0} max={99} label={t("homePens")} className="w-20" />
                    <TextField id={`ap-${m.id}`} name="awayPen" type="number" min={0} max={99} label={t("awayPens")} className="w-20" />
                  </> : <><input type="hidden" name="homePen" value="" /><input type="hidden" name="awayPen" value="" /></>}
                  <button type="submit" className={smallBtn}>{t("saveResult")}</button>
                </SportsForm>
              ) : null}
            </div>
          ) : null}
        </div>
        {eventsBlock(m)}
      </li>
    );
  };

  const standingsTable = (rows: Comp["standings"], caption: string) => (
    <Table>
      <caption className="sr-only">{caption}</caption>
      <THead><TR><TH>#</TH><TH>{t("fields.teamName")}</TH><TH>{t("abbr.p")}</TH><TH>{t("abbr.w")}</TH><TH>{t("abbr.d")}</TH><TH>{t("abbr.l")}</TH><TH>{t("abbr.gf")}</TH><TH>{t("abbr.ga")}</TH><TH>{t("abbr.gd")}</TH><TH>{t("abbr.pts")}</TH></TR></THead>
      <TBody>
        {rows.map((s, i) => (
          <TR key={s.teamId}>
            <TD className="tabular-nums">{i + 1}</TD><TD className="font-medium">{s.name}</TD>
            {[s.played, s.won, s.drawn, s.lost, s.gf, s.ga].map((v, j) => <TD key={j} className="tabular-nums">{v}</TD>)}
            <TD className="tabular-nums" dir="ltr">{s.gd > 0 ? `+${s.gd}` : s.gd}</TD><TD className="font-semibold tabular-nums">{s.points}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
  const scorers = c.players.filter((p) => p.goals > 0).slice(0, 15);
  const assists = [...c.players].filter((p) => p.assists > 0).sort((a, b) => b.assists - a.assists).slice(0, 10);
  const discipline = [...c.players].filter((p) => p.yellow + p.red > 0).sort((a, b) => b.red - a.red || b.yellow - a.yellow).slice(0, 15);
  const statTable = (caption: string, rows: Comp["players"], col: (p: Comp["players"][number]) => string) => (
    <Panel>
      <h2 className="border-b p-3 font-semibold">{caption}</h2>
      {rows.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("noStats")}</p> : (
        <Table>
          <caption className="sr-only">{caption}</caption>
          <THead><TR><TH>#</TH><TH>{t("fields.player")}</TH><TH>{t("fields.teamName")}</TH><TH>{caption}</TH></TR></THead>
          <TBody>{rows.map((p, i) => <TR key={p.key + p.team}><TD className="tabular-nums">{i + 1}</TD><TD className="font-medium">{p.name}</TD><TD>{p.team}</TD><TD className="tabular-nums">{col(p)}</TD></TR>)}</TBody>
        </Table>
      )}
    </Panel>
  );

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-competition">
      <PageHeader title={c.name}
        subtitle={<><Link href={`/${locale}/app/${listKey}`} className="underline-offset-4 hover:underline">{t(`${listKey}.title`)}</Link> · {t(`competitionFormat.${c.format}`)}{c.season ? ` · ${c.season}` : ""}</>}
        actions={<SportsStatus value={c.status} />} />
      <BookingNotice sp={sp} />

      {c.format === "league" && c.standings.length ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("standings")}</h2>
          {standingsTable(c.standings, t("standings"))}
          <p className="border-t p-3 text-xs text-muted-foreground">{t("pointsRule", { win: c.pointsWin, draw: c.pointsDraw, loss: c.pointsLoss })}</p>
        </Panel>
      ) : null}
      {c.format === "group_knockout" && groups.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.map((g) => (
            <Panel key={g}>
              <h2 className="border-b p-3 font-semibold">{t("group", { g })}</h2>
              {standingsTable(c.standings.filter((s) => s.group === g), t("group", { g }))}
            </Panel>
          ))}
          <p className="text-xs text-muted-foreground lg:col-span-2">{t("advanceRule", { n: c.advancePerGroup })}</p>
        </div>
      ) : null}
      {manage && groupStageDone && !hasKnockout && c.status === "in_progress" ? (
        <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm">{t("groupStageDone")}</p>
          <SportsForm op="competition.advance" back={back} locale={locale}>
            <input type="hidden" name="competitionId" value={c.id} />
            <button type="submit" className={submitBtn}>{t("createKnockout")}</button>
          </SportsForm>
        </Panel>
      ) : null}

      {c.players.length ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {statTable(t("topScorers"), scorers, (p) => String(p.goals))}
          {statTable(t("topAssists"), assists, (p) => String(p.assists))}
          {statTable(t("discipline"), discipline, (p) => `${p.yellow} 🟨 · ${p.red} 🟥`)}
        </div>
      ) : null}

      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("entries")} <span className="text-sm font-normal text-muted-foreground">({entered.size}/{c.maxTeams})</span></h2>
        {c.entries.length === 0 ? <div className="p-4"><EmptyState title={t("noEntries")} /></div> : (
          <ul className="divide-y">
            {c.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2 p-3">
                {e.seed ? <span className="text-xs tabular-nums text-muted-foreground">#{e.seed}</span> : null}
                <Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/teams/${e.teamId}`}>{e.name}</Link>
                {e.group ? <span className="text-xs text-muted-foreground">{t("group", { g: e.group })}</span> : null}
                <SportsStatus value={e.status} />
                {manage && c.status === "draft" && e.status === "registered" ? (
                  <SportsForm op="competition.withdraw" back={back} locale={locale} className="ms-auto">
                    <input type="hidden" name="competitionId" value={c.id} /><input type="hidden" name="entryId" value={e.id} />
                    <button type="submit" className={smallBtn}>{t("withdraw")}</button>
                  </SportsForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {manage && c.status === "draft" ? (
          <div className="flex flex-wrap items-end gap-4 border-t p-3">
            <SportsForm op="competition.addTeam" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="competitionId" value={c.id} />
              <Field label={t("fields.teamName")} htmlFor="ct-team">
                <Select id="ct-team" name="teamId" required>
                  {teams.filter((tm) => !entered.has(tm.id)).map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
                </Select>
              </Field>
              <TextField id="ct-seed" name="seed" type="number" min={1} max={64} label={t("fields.seed")} className="w-24" />
              <button type="submit" className={smallBtn}>{t("enterTeam")}</button>
            </SportsForm>
            <SportsForm op="competition.generate" back={back} locale={locale}>
              <input type="hidden" name="competitionId" value={c.id} />
              <button type="submit" className={submitBtn}>{t("generateFixtures")}</button>
            </SportsForm>
          </div>
        ) : null}
        {manage && c.status === "draft" ? (
          <p className="px-3 pb-3 text-xs text-muted-foreground">
            {t(c.format === "league" ? "generateHintLeague" : c.format === "knockout" ? "generateHintKnockout" : "generateHintGroups", { groups: c.groupCount ?? 0 })}
          </p>
        ) : null}
      </Panel>

      {sections.length ? (
        <div className="grid gap-4">
          {sections.map((s) => (
            <Panel key={`${s.stage}-${s.round}`}>
              <h2 className="border-b p-3 font-semibold">{roundLabel(s)}</h2>
              <ul>{c.matches.filter((m) => m.stage === s.stage && m.round === s.round).map(matchRow)}</ul>
            </Panel>
          ))}
        </div>
      ) : null}

      {manage && (c.status === "draft" || c.status === "in_progress") ? (
        <Panel className="p-4">
          <SportsForm op="competition.cancel" back={back} locale={locale} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="competitionId" value={c.id} />
            <TextField id="cc-reason" name="reason" label={t("fields.reason")} required maxLength={500} />
            <button type="submit" className={dangerBtn}>{t("cancelCompetition")}</button>
          </SportsForm>
          <p className="mt-2 text-xs text-muted-foreground">{t("cancelCompetitionHint")}</p>
        </Panel>
      ) : null}
    </div>
  );
}
