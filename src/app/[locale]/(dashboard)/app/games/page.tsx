import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { Amount, BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { MoreActions } from "@/components/shared/more-actions";
import { EmptyState } from "@/components/shared/states";
import { dangerBtn, EnumSelect, formGrid, ResourceSelect, SportsForm, SportsStatus, submitBtn, Tabs, TextField, WhenCell } from "@/components/sports/sports-ui";
import { Field, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { businessDateOf } from "@/lib/dates";
import { InviteDialog } from "../staff/staff-client";
import { listGames, listOrganizers, pendingGameRequests, resourceOptions } from "@/modules/sports/server/queries";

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
  const canStaff = can(actor, "staff.read");
  const [games, resources, requests, organizers] = await Promise.all([
    listGames(actor, when), manage ? resourceOptions(actor) : [], pendingGameRequests(actor), canStaff ? listOrganizers(actor) : [],
  ]);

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
              <Field label={t("fields.membersOnly")} htmlFor="g-members" hint={t("games.membersOnlyHint")}><span className="flex h-9 items-center"><input id="g-members" name="membersOnly" type="checkbox" className="size-4 accent-[var(--brand)]" /></span></Field>
            </div>
            <div><button type="submit" className={submitBtn}>{t("games.create")}</button></div>
          </SportsForm>
        </Panel>
      ) : null}
      {requests.length ? (
        <Panel>
          <h2 className="border-b p-3 font-semibold">{t("requests.title")} <span className="text-sm font-normal text-muted-foreground">({requests.length})</span></h2>
          <ul className="divide-y">
            {requests.map((r) => (
              <li key={r.id} className="grid gap-2 p-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                <div className="grid gap-0.5 text-sm">
                  <span className="font-medium">{r.title}</span>
                  <span><WhenCell start={r.start} end={r.end} locale={locale} /> · {locale === "ar" ? r.resourceAr : r.resourceEn} · {t(`format.${r.format}`)} · {r.capacity} {t("fields.players")}</span>
                  <span className="text-xs text-muted-foreground">{t("requests.by", { name: r.organizer ?? "—" })}{r.notes ? ` · ${r.notes}` : ""}</span>
                </div>
                {manage ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <SportsForm op="request.decide" back="app/games" locale={locale}>
                      <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="approve" value="1" />
                      <button type="submit" className={submitBtn}>{t("requests.approve")}</button>
                    </SportsForm>
<MoreActions label={t("requests.reject")}>
                    <SportsForm op="request.decide" back="app/games" locale={locale} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="requestId" value={r.id} /><input type="hidden" name="approve" value="0" />
                      <TextField id={`rq-${r.id}`} name="reason" label={t("fields.reason")} required maxLength={500} />
                      <button type="submit" className={dangerBtn}>{t("requests.reject")}</button>
                    </SportsForm>
</MoreActions>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="border-t p-3 text-xs text-muted-foreground">{t("requests.hint")}</p>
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
      {canStaff ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <h2 className="font-semibold">{t("organizers.title")}</h2>
            {can(actor, "staff.manage") ? <InviteDialog locale={locale} roles={[{ key: "organizer", label: t("organizers.role") }]} triggerLabel={t("organizers.invite")} /> : null}
          </div>
          {organizers.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("organizers.empty")}</p> : (
            <ul className="divide-y text-sm">
              {organizers.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 p-3">
                  <span className="font-medium">{o.name ?? o.email}</span><span dir="ltr" className="text-muted-foreground">{o.email}</span>
                  <SportsStatus value={o.status} />
                </li>
              ))}
            </ul>
          )}
          <p className="border-t p-3 text-xs text-muted-foreground">{t("organizers.hint")}</p>
        </Panel>
      ) : null}
    </div>
  );
}
