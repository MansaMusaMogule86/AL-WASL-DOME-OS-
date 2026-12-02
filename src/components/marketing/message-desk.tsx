import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { StatTile } from "@/components/billing/billing-ui";
import { BookingNotice, one, type Search } from "@/components/bookings/ops-ui";
import { SendButton } from "@/components/messaging/send-button";
import { fmtWhen, gmailComposeHref, linkBtn, mailtoHref, whatsappHref } from "@/components/engagement/engagement-ui";
import { fillTemplate, MarketingForm, textarea } from "@/components/marketing/marketing-ui";
import { formGrid, smallBtn, submitBtn, TextField } from "@/components/sports/sports-ui";
import { Alert, Badge, Field, Input, PageHeader, Panel, Select } from "@/components/ui/primitives";
import { can, type StaffActor } from "@/lib/auth/actor";
import { cn } from "@/lib/utils";
import { listTemplates } from "@/modules/engagement/server/queries";
import { deskStats, listThreads, recipients, threadMessages, type DeskChannel } from "@/modules/marketing/server/queries";

/**
 * WhatsApp / e-mail desk (D-059). Nothing is sent or received by the system (no provider authorized): staff prepare a
 * message, open it in their own WhatsApp or Gmail with one click, and the log keeps every conversation. Replies are
 * logged by staff ("Log a reply"). Provider sync can be added later behind written authorization.
 */
export async function MessageDesk({ actor, locale, channel, sp }: { actor: StaffActor; locale: "en" | "ar"; channel: DeskChannel; sp: Search }) {
  const t = await getTranslations("marketing");
  const path = channel === "whatsapp" ? "app/marketing/whatsapp" : "app/marketing/inbox";
  const base = `/${locale}/${path}`;
  const q = one(sp.q).trim().slice(0, 60) || undefined;
  const threadKey = one(sp.thread).trim().slice(0, 254) || undefined;
  const to = one(sp.to);
  const templateId = one(sp.template);
  const loggedId = one(sp.logged);
  const manage = can(actor, "communications.manage");
  const [threads, stats, people, templates, conversation] = await Promise.all([
    listThreads(actor, channel, q), deskStats(actor, channel), manage ? recipients(actor, channel) : Promise.resolve([]),
    listTemplates(actor).catch(() => []), threadKey ? threadMessages(actor, channel, threadKey) : Promise.resolve([]),
  ]);
  const [kind, id] = to.split(":");
  const target = people.find((p) => p.kind === kind && p.id === id);
  const active = threads.find((x) => x.key === threadKey);
  const venue = locale === "ar" ? actor.organization.displayNameAr : actor.organization.displayNameEn;
  const tpl = templates.find((x) => x.id === templateId && x.active && (x.channel === "any" || x.channel === channel));
  const recipientName = target?.name ?? active?.name ?? null;
  const preparedBody = tpl ? fillTemplate(locale === "ar" && tpl.bodyAr ? tpl.bodyAr : tpl.bodyEn, { name: recipientName, venue }) : "";
  const lastSubject = active ? [...conversation].reverse().find((mm) => mm.subject)?.subject ?? null : null;
  const preparedSubject = tpl?.subject ? fillTemplate(tpl.subject, { name: recipientName, venue })
    : lastSubject ? (/^re:/i.test(lastSubject) ? lastSubject : `Re: ${lastSubject}`) : "";
  const justLogged = loggedId ? [...conversation, ...threads.map((x) => x.last)].find((m) => m.id === loggedId) : undefined;
  const loggedThread = justLogged ? threads.find((x) => x.last.id === justLogged.id) ?? active : undefined;
  const open = (phoneOrEmail: string, subject: string | null, body: string) =>
    channel === "whatsapp" ? whatsappHref(phoneOrEmail, body) : gmailComposeHref(phoneOrEmail, subject, body);
  const keep = (extra: Record<string, string>) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...extra })}`;
  const backHere = `${path}${threadKey ? `?thread=${encodeURIComponent(threadKey)}` : ""}`;
  const addr = (x: { phone: string | null; email: string | null }) => (channel === "whatsapp" ? x.phone : x.email);
  const title = channel === "whatsapp" ? t("waTitle") : t("inboxTitle");

  // Pre-filled recipient fields for the compose / reply form
  const pre = active
    ? { customerId: active.customerId ?? "", contactId: "", name: active.name ?? "", phone: active.phone ?? "", email: active.email ?? "" }
    : target
      ? { customerId: target.kind === "customer" ? target.id : "", contactId: target.kind === "contact" ? target.id : "", name: target.name, phone: target.phone ?? "", email: target.email ?? "" }
      : { customerId: "", contactId: "", name: "", phone: "", email: "" };

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour={channel === "whatsapp" ? "whatsapp-desk" : "email-desk"}>
      <PageHeader title={title} subtitle={channel === "whatsapp" ? t("waSubtitle") : t("inboxSubtitle")} />
      <BookingNotice sp={sp} />
      <Alert tone="info">{channel === "whatsapp" ? t("waNotConnected") : t("inboxNotConnected")}</Alert>
      {justLogged && loggedThread && addr(loggedThread) ? (
        <Alert tone="success">
          <span className="me-2">{t("openNow")}</span>
          <a className={linkBtn} target={channel === "whatsapp" ? "_blank" : undefined} rel="noopener noreferrer"
            href={open(addr(loggedThread)!, justLogged.subject, justLogged.body)}>{channel === "whatsapp" ? t("openWhatsapp") : t("openGmail")}</a>
          {channel === "email" ? <a className={`${linkBtn} ms-2`} href={mailtoHref(addr(loggedThread)!, justLogged.subject, justLogged.body)}>{t("otherMailApp")}</a> : null}
          <SendButton actor={actor} locale={locale} communicationId={justLogged.id} channel={channel}
            back={`${backHere}${backHere.includes("?") ? "&" : "?"}logged=${justLogged.id}`} sendError={one(sp.sendError)} />
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label={t("sent7")}>{stats.out7}</StatTile>
        <StatTile label={t("received7")}>{stats.in7}</StatTile>
        <StatTile label={t("people30")}>{stats.people30}</StatTile>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <Panel className="grid content-start">
          <form method="get" action={base} className="flex gap-2 border-b p-3" aria-label={t("searchConversations")}>
            <Input name="q" defaultValue={q ?? ""} placeholder={t("searchConversations")} aria-label={t("searchConversations")} maxLength={60} />
            <button type="submit" className={smallBtn}>{t("search")}</button>
          </form>
          <div className="flex items-center justify-between border-b px-3 py-2 text-xs text-muted-foreground">
            <span>{t("conversations", { n: threads.length })}</span>
            {manage ? <Link href={keep({})} className="font-medium text-foreground underline-offset-2 hover:underline">{t("newMessage")}</Link> : null}
          </div>
          {threads.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{q ? t("noMatches") : t("noConversations")}</p> : (
            <ul className="max-h-[36rem] divide-y overflow-y-auto">
              {threads.map((x) => (
                <li key={x.key}>
                  <Link href={keep({ thread: x.key })} aria-current={x.key === threadKey ? "true" : undefined}
                    className={cn("grid gap-0.5 p-3 text-sm hover:bg-muted", x.key === threadKey && "bg-muted")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{x.name ?? x.key}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{fmtWhen(x.last.createdAt, locale)}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground" dir="ltr">{x.key}{x.academyName ? ` · ${x.academyName}` : ""}</span>
                    <span className="flex items-center gap-1.5 text-xs">
                      <Badge tone={x.last.direction === "inbound" ? "info" : "neutral"}>{x.last.direction === "inbound" ? t("received") : t("sent")}</Badge>
                      <span className="truncate text-muted-foreground" dir="auto">{x.last.subject ? `${x.last.subject} — ` : ""}{x.last.body}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="grid content-start gap-3 p-3">
          {active ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <div className="grid gap-0.5">
                  <h2 className="font-medium">{active.name ?? active.key}</h2>
                  <span className="text-xs text-muted-foreground" dir="ltr">{active.key}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {addr(active) ? <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={open(addr(active)!, null, "")}>{channel === "whatsapp" ? t("openChat") : t("openGmail")}</a> : null}
                  {active.customerId && can(actor, "customers.read") ? <Link className={smallBtn} href={`/${locale}/app/customers/${active.customerId}`}>{t("customerProfile")}</Link> : null}
                </div>
              </div>
              <ol className="grid max-h-[28rem] gap-2 overflow-y-auto" aria-label={t("conversation")}>
                {conversation.map((mm) => (
                  <li key={mm.id} className={cn("grid max-w-[85%] gap-1 rounded-panel border p-2 text-sm", mm.direction === "outbound" ? "ms-auto bg-brand/10" : "me-auto bg-surface")}>
                    {mm.subject ? <span className="font-medium">{mm.subject}</span> : null}
                    <span className="whitespace-pre-wrap" dir="auto">{mm.body}</span>
                    <span className="text-[11px] text-muted-foreground">{fmtWhen(mm.createdAt, locale)}{mm.staffName ? ` · ${mm.staffName}` : ""}
                      {mm.campaignId ? ` · ${t("fromCampaign")}` : ""}{mm.automationKey ? ` · ${t("fromAutomation")}` : ""}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : manage ? (
            <form method="get" action={base} className="grid gap-3 border-b pb-3" aria-label={t("chooseRecipient")}>
              <h2 className="font-medium">{t("newMessage")}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("recipient")} htmlFor="md-to" hint={t("recipientHint")}>
                  <Select id="md-to" name="to" defaultValue={to}>
                    <option value="">{t("typeNumber")}</option>
                    {people.some((p) => p.kind === "customer") ? <optgroup label={t("customers")}>
                      {people.filter((p) => p.kind === "customer").map((p) => <option key={`c${p.id}`} value={`customer:${p.id}`}>{p.name} · {addr(p)}{p.consent ? "" : ` · ${t("noConsentShort")}`}</option>)}
                    </optgroup> : null}
                    {people.some((p) => p.kind === "contact") ? <optgroup label={t("academyContacts")}>
                      {people.filter((p) => p.kind === "contact").map((p) => <option key={`a${p.id}`} value={`contact:${p.id}`}>{p.name} · {p.academyName} · {addr(p)}</option>)}
                    </optgroup> : null}
                  </Select>
                </Field>
                <Field label={t("template")} htmlFor="md-tpl">
                  <Select id="md-tpl" name="template" defaultValue={tpl?.id ?? ""}>
                    <option value="">{t("noTemplate")}</option>
                    {templates.filter((x) => x.active && (x.channel === "any" || x.channel === channel)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Select>
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={smallBtn}>{t("prepare")}</button>
                <Link href={`/${locale}/app/academies/communications?tab=templates`} className="text-xs underline-offset-2 hover:underline">{t("manageTemplates")}</Link>
              </div>
              {target && target.kind === "customer" && !target.consent ? <p className="text-xs text-warning">{t("noConsentWarning")}</p> : null}
            </form>
          ) : <p className="text-sm text-muted-foreground">{t("pickConversation")}</p>}

          {manage ? (
            <MarketingForm op="msg.log" back={backHere} locale={locale} className="grid gap-3" label={active ? t("reply") : t("compose")}>
              <input type="hidden" name="channel" value={channel} />
              <input type="hidden" name="customerId" value={pre.customerId} />
              <input type="hidden" name="contactId" value={pre.contactId} />
              <input type="hidden" name="templateId" value={tpl?.id ?? ""} />
              <div className={active ? "hidden" : formGrid}>
                <TextField id="md-name" name="contactName" label={t("name")} defaultValue={pre.name} maxLength={160} />
                {channel === "whatsapp"
                  ? <TextField id="md-phone" name="contactPhone" label={t("whatsappNumber")} defaultValue={pre.phone} dir="ltr" required placeholder="+9715…" maxLength={20} />
                  : <TextField id="md-email" name="contactEmail" type="email" label={t("emailAddress")} defaultValue={pre.email} dir="ltr" required maxLength={254} />}
              </div>
              {channel === "email" ? <TextField id="md-subject" name="subject" label={t("subject")} defaultValue={preparedSubject} maxLength={200} /> : null}
              <Field label={active ? t("reply") : t("message")} htmlFor="md-body" hint={t("placeholders")}>
                <textarea id="md-body" name="body" required maxLength={4000} defaultValue={preparedBody} className={textarea} dir="auto" />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" name="direction" value="outbound" className={submitBtn}>{channel === "whatsapp" ? t("logAndOpenWa") : t("logAndOpenGmail")}</button>
                <button type="submit" name="direction" value="inbound" className={smallBtn}>{t("logReceived")}</button>
              </div>
              <p className="text-xs text-muted-foreground">{t("deskHint")}</p>
            </MarketingForm>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
