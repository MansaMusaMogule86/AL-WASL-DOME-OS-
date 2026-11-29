import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, SportsForm, SportsStatus, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { getTeam } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.teams"))("title") };
}

export default async function TeamPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const team = await getTeam(actor, id);
  if (!team) notFound();
  const sp = await searchParams;
  const manage = can(actor, "sports.manage");
  const back = `app/teams/${team.id}`;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader title={team.name}
        subtitle={<><Link href={`/${locale}/app/teams`} className="underline-offset-4 hover:underline">{t("teams.title")}</Link> · {t(`teamCategory.${team.category}`)}{team.captainName ? ` · ${t("fields.captain")}: ${team.captainName}` : ""}</>}
        actions={<div className="flex items-center gap-2"><SportsStatus value={team.status} />
          {manage ? (
            <SportsForm op="team.status" back={back} locale={locale}>
              <input type="hidden" name="teamId" value={team.id} />
              <input type="hidden" name="status" value={team.status === "active" ? "archived" : "active"} />
              <button type="submit" className={smallBtn}>{team.status === "active" ? t("teams.archive") : t("teams.restore")}</button>
            </SportsForm>
          ) : null}</div>} />
      <BookingNotice sp={sp} />
      {manage && team.status === "active" ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("teams.addMember")}</h2>
          <SportsForm op="member.add" back={back} locale={locale} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="teamId" value={team.id} />
            <TextField id="m-name" name="playerName" label={t("fields.playerName")} required maxLength={120} />
            <TextField id="m-phone" name="phone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
            <TextField id="m-shirt" name="shirt" type="number" min={0} max={99} label={t("fields.shirt")} className="w-24" />
            <EnumSelect id="m-role" name="role" label={t("fields.role")} values={["player", "captain", "coach", "manager"]} ns="sports.memberRole" />
            <button type="submit" className={submitBtn}>{t("teams.add")}</button>
          </SportsForm>
        </Panel>
      ) : null}
      <Panel>
        <h2 className="border-b p-3 font-semibold">{t("teams.roster")}</h2>
        {team.members.length === 0 ? <div className="p-4"><EmptyState title={t("teams.noMembers")} /></div> : (
          <Table>
            <caption className="sr-only">{t("teams.roster")}</caption>
            <THead><TR><TH>#</TH><TH>{t("fields.playerName")}</TH><TH>{t("fields.role")}</TH><TH>{t("fields.phone")}</TH><TH>{t("fields.status")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
            <TBody>
              {team.members.map((m) => (
                <TR key={m.id} className={m.active ? undefined : "opacity-60"}>
                  <TD className="tabular-nums">{m.shirt ?? "—"}</TD>
                  <TD className="font-medium">{m.name}</TD>
                  <TD>{t(`memberRole.${m.role}`)}</TD>
                  <TD dir="ltr">{m.phone ?? "—"}</TD>
                  <TD><SportsStatus value={m.active ? "active" : "archived"} /></TD>
                  {manage ? <TD>
                    <SportsForm op="member.active" back={back} locale={locale}>
                      <input type="hidden" name="teamId" value={team.id} />
                      <input type="hidden" name="memberId" value={m.id} />
                      <input type="hidden" name="active" value={m.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{m.active ? t("teams.removeMember") : t("teams.restoreMember")}</button>
                    </SportsForm>
                  </TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      {team.competitions.length ? (
        <Panel className="p-4">
          <h2 className="mb-2 font-semibold">{t("teams.competitions")}</h2>
          <ul className="grid gap-1 text-sm">
            {team.competitions.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <Link className="underline-offset-4 hover:underline" href={`/${locale}/app/competitions/${c.id}`}>{c.name}</Link>
                <span className="text-xs text-muted-foreground">{t(`competitionFormat.${c.format}`)}</span>
                <SportsStatus value={c.status} />
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
