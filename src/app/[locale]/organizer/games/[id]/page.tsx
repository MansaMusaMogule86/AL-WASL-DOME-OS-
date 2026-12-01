import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingNotice, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EmptyState } from "@/components/shared/states";
import { SportsStatus, smallBtn, submitBtn, TextField, WhenCell } from "@/components/sports/sports-ui";
import { PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { organizerAction } from "@/modules/organizer/server/actions";
import { requireOrganizer } from "@/modules/organizer/server/auth";
import { myGame, myGameExtras } from "@/modules/organizer/server/queries";
import { Badge, Field, Select } from "@/components/ui/primitives";
import { formatMoney, money } from "@/lib/money";

export async function generateMetadata() {
  return { title: (await getTranslations("organizer"))("title") };
}

export default async function OrganizerGame({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const o = await requireOrganizer(locale);
  const t = await getTranslations("organizer");
  const ts = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const g = await myGame(o, id);
  if (!g) notFound();
  const sp = await searchParams;
  const back = `organizer/games/${g.id}`;
  const tsv = await getTranslations("services");
  const { items, extras } = await myGameExtras(o, g.id);
  const fmt = (minor: string) => formatMoney(money(BigInt(minor), "AED"), locale);
  const tone = { requested: "warning", confirmed: "info", declined: "neutral", delivered: "success", cancelled: "neutral" } as const;
  const active = g.status === "open" || g.status === "closed";
  const hidden = (op: string) => (<><input type="hidden" name="locale" value={locale} /><input type="hidden" name="back" value={back} /><input type="hidden" name="op" value={op} /><input type="hidden" name="gameId" value={g.id} /></>);
  const regBtn = (regId: string, to: string, label: string, side?: string) => (
    <form action={organizerAction}>
      {hidden("game.registration")}<input type="hidden" name="registrationId" value={regId} /><input type="hidden" name="to" value={to} />
      {side ? <input type="hidden" name="side" value={side} /> : null}
      <button type="submit" className={smallBtn}>{label}</button>
    </form>
  );

  return (
    <>
      <PageHeader title={g.title} subtitle={<Link href={`/${locale}/organizer`} className="underline-offset-4 hover:underline">{t("title")}</Link>} actions={<SportsStatus value={g.status} />} />
      <BookingNotice sp={sp} />
      <Panel className="flex flex-wrap gap-6 p-4 text-sm">
        <WhenCell start={g.start} end={g.end} locale={locale} />
        <span>{locale === "ar" ? g.resourceAr : g.resourceEn}</span>
        <span>{ts(`format.${g.format}`)}</span>
        <span className="tabular-nums">{g.registrations.filter((r) => r.status === "registered" || r.status === "checked_in").length}/{g.capacity}</span>
      </Panel>
      {g.status === "open" ? (
        <Panel className="p-4">
          <form action={organizerAction} className="flex flex-wrap items-end gap-3" aria-label={ts("games.addPlayer")}>
            {hidden("game.register")}
            <TextField id="op-name" name="name" label={ts("fields.playerName")} required maxLength={120} />
            <TextField id="op-phone" name="phone" type="tel" label={ts("fields.phone")} placeholder="+9715…" dir="ltr" />
            <button type="submit" className={submitBtn}>{ts("games.register")}</button>
          </form>
        </Panel>
      ) : null}
      <Panel>
        <h2 className="border-b p-3 font-semibold">{ts("games.registrations")}</h2>
        {g.registrations.length === 0 ? <div className="p-4"><EmptyState title={ts("games.noPlayers")} /></div> : (
          <Table>
            <caption className="sr-only">{ts("games.registrations")}</caption>
            <THead><TR><TH>{ts("fields.playerName")}</TH><TH>{ts("fields.phone")}</TH><TH>{ts("fields.side")}</TH><TH>{ts("fields.status")}</TH>{active ? <TH>{ts("actions")}</TH> : null}</TR></THead>
            <TBody>
              {g.registrations.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium">{r.name}</TD><TD dir="ltr">{r.phone ?? "—"}</TD><TD>{r.side ?? "—"}</TD><TD><SportsStatus value={r.status} /></TD>
                  {active ? <TD><div className="flex flex-wrap gap-1.5">
                    {r.status === "registered" ? regBtn(r.id, "checked_in", ts("games.checkIn")) : null}
                    {r.status === "checked_in" ? regBtn(r.id, "registered", ts("games.undoCheckIn")) : null}
                    {r.status === "registered" || r.status === "checked_in" ? <>{regBtn(r.id, "side", "A", "A")}{regBtn(r.id, "side", "B", "B")}</> : null}
                    {r.status === "registered" || r.status === "waitlisted" ? regBtn(r.id, "cancelled", ts("games.removePlayer")) : null}
                  </div></TD> : null}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <Panel>
        <h2 className="border-b p-3 font-medium">{t("extrasTitle")}</h2>
        {extras.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{t("extrasNone")}</p> : (
          <ul className="divide-y text-sm">{extras.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>{x.quantity}× {x.itemName}{x.notes ? <span className="block text-xs text-muted-foreground">{x.notes}</span> : null}</span>
              <span className="flex items-center gap-2">
                {x.unitPriceMinor ? <span className="tabular-nums">{fmt(String(BigInt(x.unitPriceMinor) * BigInt(x.quantity)))}</span> : <span className="text-xs text-muted-foreground">{tsv("toQuote")}</span>}
                <Badge tone={tone[x.status as keyof typeof tone] ?? "neutral"} dot>{tsv(`status.${x.status}`)}</Badge>
                {x.status === "requested" ? (
                  <form action={organizerAction}>{hidden("extra.cancel")}<input type="hidden" name="requestId" value={x.id} />
                    <button type="submit" className={smallBtn}>{tsv("cancel")}</button></form>) : null}
              </span>
              {x.note ? <span className="w-full text-xs text-muted-foreground">{x.note}</span> : null}
            </li>))}
          </ul>
        )}
        {active && items.length ? (
          <form action={organizerAction} className="flex flex-wrap items-end gap-3 border-t p-3" aria-label={t("extrasAdd")}>
            {hidden("extra.request")}
            <Field label={tsv("item")} htmlFor="ox-p">
              <Select id="ox-p" name="productId" defaultValue={items[0]!.id}>{items.map((i) => (
                <option key={i.id} value={i.id}>{locale === "ar" && i.nameAr ? i.nameAr : i.nameEn} — {i.onRequest ? tsv("onRequest") : fmt(i.priceMinor)}{i.leadTimeHours ? ` · ${tsv("noticeH", { h: i.leadTimeHours })}` : ""}</option>))}
              </Select>
            </Field>
            <TextField id="ox-q" name="quantity" type="number" min={1} max={100} label={tsv("qty")} required defaultValue={1} />
            <TextField id="ox-n" name="notes" label={tsv("notes")} maxLength={1000} />
            <button type="submit" className={submitBtn}>{t("extrasAdd")}</button>
            <p className="w-full text-xs text-muted-foreground">{t("extrasHint")}</p>
          </form>
        ) : null}
      </Panel>
      {active ? (
        <Panel className="flex flex-wrap items-center gap-3 p-4">
          <form action={organizerAction}>
            {hidden("game.transition")}<input type="hidden" name="to" value={g.status === "open" ? "closed" : "open"} />
            <button type="submit" className={smallBtn}>{g.status === "open" ? ts("games.close") : ts("games.reopen")}</button>
          </form>
          <p className="text-xs text-muted-foreground">{t("cancelByStaff")}</p>
        </Panel>
      ) : null}
    </>
  );
}
