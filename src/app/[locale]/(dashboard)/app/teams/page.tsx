import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, formGrid, SportsForm, SportsStatus, submitBtn, Tabs, TextField } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { listTeams } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.teams"))("title") };
}

export default async function TeamsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const sp = await searchParams;
  const all = one(sp.show) === "all";
  const teams = await listTeams(actor, all);
  const manage = can(actor, "sports.manage");

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-teams">
      <PageHeader title={t("teams.title")} subtitle={t("teams.subtitle")} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("teams.new")}</h2>
          <SportsForm op="team.create" back="app/teams" locale={locale} className="grid gap-3">
            <div className={formGrid}>
              <TextField id="t-name" name="name" label={t("fields.teamName")} required maxLength={80} />
              <TextField id="t-short" name="shortName" label={t("fields.shortName")} maxLength={12} />
              <EnumSelect id="t-cat" name="category" label={t("fields.category")} values={["community", "corporate", "academy", "internal", "other"]} ns="sports.teamCategory" />
              <TextField id="t-color" name="color" type="color" label={t("fields.color")} defaultValue="#ffdd00" />
              <TextField id="t-cap" name="captainName" label={t("fields.captain")} maxLength={120} />
              <TextField id="t-capp" name="captainPhone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
            </div>
            <div><button type="submit" className={submitBtn}>{t("teams.create")}</button></div>
          </SportsForm>
        </Panel>
      ) : null}
      <Panel>
        <div className="border-b p-3">
          <Tabs current={all ? "all" : "active"} items={[
            { key: "active", href: `/${locale}/app/teams`, label: t("teams.active") },
            { key: "all", href: `/${locale}/app/teams?show=all`, label: t("teams.all") },
          ]} />
        </div>
        {teams.length === 0 ? <div className="p-4"><EmptyState title={t("teams.empty")} /></div> : (
          <Table>
            <caption className="sr-only">{t("teams.title")}</caption>
            <THead><TR><TH>{t("fields.teamName")}</TH><TH>{t("fields.category")}</TH><TH>{t("fields.captain")}</TH><TH>{t("fields.players")}</TH><TH>{t("fields.status")}</TH></TR></THead>
            <TBody>
              {teams.map((tm) => (
                <TR key={tm.id}>
                  <TD><span className="flex items-center gap-2">
                    <span aria-hidden className="size-3 rounded-full border" style={{ background: tm.color ?? "transparent" }} />
                    <Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/teams/${tm.id}`}>{tm.name}</Link>
                    {tm.shortName ? <span className="text-xs text-muted-foreground">{tm.shortName}</span> : null}
                  </span></TD>
                  <TD>{t(`teamCategory.${tm.category}`)}</TD>
                  <TD>{tm.captainName ?? "—"} {tm.captainPhone ? <span dir="ltr" className="text-xs text-muted-foreground">{tm.captainPhone}</span> : null}</TD>
                  <TD className="tabular-nums">{tm.members}</TD>
                  <TD><SportsStatus value={tm.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
