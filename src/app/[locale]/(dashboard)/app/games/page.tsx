import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { Amount, BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { EnumSelect, formGrid, ResourceSelect, SportsForm, SportsStatus, submitBtn, Tabs, TextField, WhenCell } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { listGames, resourceOptions } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.games"))("title") };
}

export default async function GamesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const sp = await searchParams;
  const when = one(sp.when) === "past" ? "past" : "upcoming";
  const manage = can(actor, "sports.manage");
  const [games, resources] = await Promise.all([listGames(actor, when), manage ? resourceOptions(actor) : []]);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="sports-games">
      <PageHeader title={t("games.title")} subtitle={t("games.subtitle")} />
      <BookingNotice sp={sp} />
      {manage ? (
        <Panel className="p-4">
          <h2 className="mb-3 font-semibold">{t("games.new")}</h2>
          <SportsForm op="game.create" back="app/games" locale={locale} className="grid gap-3">
            <div className={formGrid}>
              <TextField id="g-title" name="title" label={t("fields.title")} required maxLength={120} />
              <ResourceSelect id="g-res" resources={resources} locale={locale} label={t("fields.pitch")} />
              <TextField id="g-date" name="date" type="date" label={t("fields.date")} required defaultValue={businessDateOf(new Date())} />
              <div className="grid grid-cols-2 gap-2">
                <TextField id="g-start" name="startTime" type="time" step={1800} label={t("fields.start")} required defaultValue="19:00" />
                <TextField id="g-end" name="endTime" type="time" step={1800} label={t("fields.end")} required defaultValue="20:00" />
              </div>
              <EnumSelect id="g-format" name="format" label={t("fields.format")} values={["5v5", "6v6", "7v7", "9v9", "other"]} ns="sports.format" defaultValue="6v6" />
              <EnumSelect id="g-skill" name="skill" label={t("fields.skill")} values={["open", "beginner", "intermediate", "advanced"]} ns="sports.skill" />
              <TextField id="g-cap" name="capacity" type="number" min={2} max={40} label={t("fields.capacity")} required defaultValue={12} />
              <TextField id="g-fee" name="fee" label={t("fields.feePerPlayer")} hint={t("moneyNotCollected")} placeholder="0.00" dir="ltr" />
              <TextField id="g-org" name="organizerName" label={t("fields.organizer")} maxLength={120} />
              <TextField id="g-orgp" name="organizerPhone" type="tel" label={t("fields.phone")} placeholder="+9715…" dir="ltr" />
              <TextField id="g-notes" name="notes" label={t("fields.notes")} className="sm:col-span-2" maxLength={2000} />
            </div>
            <div><button type="submit" className={submitBtn}>{t("games.create")}</button></div>
          </SportsForm>
        </Panel>
      ) : null}
      <Panel>
        <div className="border-b p-3">
          <Tabs current={when} items={[
            { key: "upcoming", href: `/${locale}/app/games`, label: t("upcoming") },
            { key: "past", href: `/${locale}/app/games?when=past`, label: t("past") },
          ]} />
        </div>
        {games.length === 0 ? <div className="p-4"><EmptyState title={t("games.empty")} /></div> : (
          <Table>
            <caption className="sr-only">{t("games.title")}</caption>
            <THead><TR>
              <TH>{t("fields.title")}</TH><TH>{t("fields.when")}</TH><TH>{t("fields.pitch")}</TH>
              <TH>{t("fields.players")}</TH><TH>{t("fields.feePerPlayer")}</TH><TH>{t("fields.status")}</TH>
            </TR></THead>
            <TBody>
              {games.map((g) => (
                <TR key={g.id}>
                  <TD><Link className="font-medium underline-offset-4 hover:underline" href={`/${locale}/app/games/${g.id}`}>{g.title}</Link>
                    <span className="block text-xs text-muted-foreground">{t(`format.${g.format}`)} · {t(`skill.${g.skill}`)}</span></TD>
                  <TD><WhenCell start={g.start} end={g.end} locale={locale} /></TD>
                  <TD>{locale === "ar" ? g.resourceAr : g.resourceEn}</TD>
                  <TD className="tabular-nums">{g.taken}/{g.capacity}{g.waiting ? <span className="ms-1 text-xs text-muted-foreground">+{g.waiting} {t("waitlist")}</span> : null}</TD>
                  <TD>{g.feeMinor ? <Amount minor={g.feeMinor} currency={g.currency} locale={locale} /> : "—"}</TD>
                  <TD><SportsStatus value={g.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
