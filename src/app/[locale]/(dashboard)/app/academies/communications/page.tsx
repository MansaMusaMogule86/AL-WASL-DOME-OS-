import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { academyName, Money } from "@/components/billing/billing-ui";
import { BookingNotice, one, UUID_RE, type Search } from "@/components/bookings/ops-ui";
import { EngagementForm, fmtWhen, linkBtn, mailtoHref, whatsappHref } from "@/components/engagement/engagement-ui";
import { formGrid, smallBtn, submitBtn, Tabs, TextField } from "@/components/sports/sports-ui";
import { Alert, Badge, Field, PageHeader, Panel, Select, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatMoney, money } from "@/lib/money";
import { academyOutstanding, commsTargets, listCommunications, listTemplates } from "@/modules/engagement/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("engagement"))("commsTitle") };
}

const CHANNELS = ["whatsapp", "email", "phone_call", "sms", "in_person", "other"] as const;
const textarea = "min-h-36 w-full rounded-control border border-input bg-background p-2 text-sm";

/**
 * Academy communications desk (D-056). The system never sends messages (no provider is authorized, Phase 07):
 * staff prepare the text here, open it in their own WhatsApp / email, and the log keeps the record.
 */
export default async function CommunicationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "communications.read");
  const t = await getTranslations("engagement");
  const sp = await searchParams;
  const tab = one(sp.tab) === "templates" ? "templates" : "messages";
  const academyId = UUID_RE.test(one(sp.academy)) ? one(sp.academy) : undefined;
  const contactId = UUID_RE.test(one(sp.contact)) ? one(sp.contact) : undefined;
  const templateId = UUID_RE.test(one(sp.template)) ? one(sp.template) : undefined;
  const channel = (CHANNELS as readonly string[]).includes(one(sp.channel)) ? one(sp.channel) : "whatsapp";
  const loggedId = UUID_RE.test(one(sp.logged)) ? one(sp.logged) : undefined;
  const manage = can(actor, "communications.manage");
  const [targets, templates, log] = await Promise.all([commsTargets(actor), listTemplates(actor), listCommunications(actor, academyId)]);

  const academy = targets.academies.find((a) => a.id === academyId);
  const contact = targets.contacts.find((c) => c.id === contactId && (!academyId || c.academyId === academyId));
  const template = templates.find((x) => x.id === templateId);
  const outstanding = academy && can(actor, "invoices.read") ? await academyOutstanding(actor, academy.id) : null;
  const venue = locale === "ar" ? actor.organization.displayNameAr : actor.organization.displayNameEn;
  const fill = (s: string) => s
    .replaceAll("{academy}", academy ? academyName(academy.nameEn, academy.nameAr, locale) : "")
    .replaceAll("{contact}", contact?.name ?? "")
    .replaceAll("{outstanding}", outstanding ? formatMoney(money(BigInt(outstanding), "AED"), locale) : "—")
    .replaceAll("{venue}", venue);
  const preparedBody = template ? fill(locale === "ar" && template.bodyAr ? template.bodyAr : template.bodyEn) : "";
  const preparedSubject = template?.subject ? fill(template.subject) : "";
  const logged = loggedId ? log.find((l) => l.id === loggedId) : undefined;
  const base = `/${locale}/app/academies/communications`;
  const contactsShown = targets.contacts.filter((c) => !academyId || c.academyId === academyId);

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5" data-tour="academy-comms">
      <PageHeader title={t("commsTitle")} subtitle={t("commsSubtitle")} />
      <BookingNotice sp={sp} />
      {logged ? (
        <Alert tone="success">
          <span className="me-2">{t("openNow")}</span>
          {logged.channel === "whatsapp" && logged.contactPhone ? <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={whatsappHref(logged.contactPhone, logged.body)}>{t("openWhatsapp")}</a> : null}
          {logged.channel === "email" && logged.contactEmail ? <a className={linkBtn} href={mailtoHref(logged.contactEmail, logged.subject, logged.body)}>{t("openEmail")}</a> : null}
        </Alert>
      ) : null}
      <Tabs current={tab} items={[
        { key: "messages", label: t("tabMessages"), href: base },
        { key: "templates", label: t("tabTemplates"), href: `${base}?tab=templates` },
      ]} />

      {tab === "messages" ? (
        <>
          {manage ? (
            <Panel className="grid gap-4 p-3">
              <form method="get" action={base} className="grid gap-3" aria-label={t("prepare")}>
                <h2 className="font-medium">{t("newMessage")}</h2>
                <div className={formGrid}>
                  <Field label={t("academy")} htmlFor="cm-academy">
                    <Select id="cm-academy" name="academy" defaultValue={academyId ?? ""}>
                      <option value="">{t("noAcademy")}</option>
                      {targets.academies.map((a) => <option key={a.id} value={a.id}>{academyName(a.nameEn, a.nameAr, locale)}</option>)}
                    </Select>
                  </Field>
                  <Field label={t("contact")} htmlFor="cm-contact" hint={t("contactHint")}>
                    <Select id="cm-contact" name="contact" defaultValue={contact?.id ?? ""}>
                      <option value="">{t("noContact")}</option>
                      {contactsShown.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ""}</option>)}
                    </Select>
                  </Field>
                  <Field label={t("template")} htmlFor="cm-template">
                    <Select id="cm-template" name="template" defaultValue={templateId ?? ""}>
                      <option value="">{t("noTemplate")}</option>
                      {templates.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </Select>
                  </Field>
                  <Field label={t("channel")} htmlFor="cm-channel">
                    <Select id="cm-channel" name="channel" defaultValue={channel}>{CHANNELS.map((c) => <option key={c} value={c}>{t(`channels.${c}`)}</option>)}</Select>
                  </Field>
                </div>
                <div><button type="submit" className={smallBtn}>{t("prepare")}</button></div>
              </form>

              <EngagementForm op="comm.log" back={`app/academies/communications`} locale={locale} className="grid gap-3 border-t pt-3" label={t("saveLog")}>
                <input type="hidden" name="academyId" value={academy?.id ?? ""} />
                <input type="hidden" name="contactId" value={contact?.id ?? ""} />
                <input type="hidden" name="templateId" value={template?.id ?? ""} />
                <input type="hidden" name="channel" value={channel} />
                <div className={formGrid}>
                  <TextField id="lg-name" name="contactName" label={t("contactName")} defaultValue={contact?.name ?? ""} maxLength={160} />
                  <TextField id="lg-phone" name="contactPhone" label={t("phone")} defaultValue={contact?.phone ?? ""} dir="ltr" required={channel === "whatsapp"} />
                  <TextField id="lg-email" name="contactEmail" type="email" label={t("email")} defaultValue={contact?.email ?? ""} dir="ltr" required={channel === "email"} />
                  <Field label={t("direction")} htmlFor="lg-dir">
                    <Select id="lg-dir" name="direction" defaultValue="outbound"><option value="outbound">{t("outbound")}</option><option value="inbound">{t("inbound")}</option></Select>
                  </Field>
                  {channel === "email" ? <TextField id="lg-subject" name="subject" label={t("subject")} defaultValue={preparedSubject} maxLength={200} className="sm:col-span-4" /> : null}
                </div>
                <Field label={t("message")} htmlFor="lg-body" hint={t("placeholdersHint")}>
                  <textarea id="lg-body" name="body" required maxLength={4000} defaultValue={preparedBody} className={textarea} dir="auto" />
                </Field>
                {outstanding ? <p className="text-xs text-muted-foreground">{t("outstandingNow")}: <Money minor={outstanding} locale={locale} /></p> : null}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" className={submitBtn}>{channel === "whatsapp" ? t("saveAndWhatsapp") : channel === "email" ? t("saveAndEmail") : t("saveLog")}</button>
                  <span className="text-xs text-muted-foreground">{t("noSendingNote")}</span>
                </div>
              </EngagementForm>
            </Panel>
          ) : null}

          <Panel>
            <h2 className="border-b p-3 font-medium">{t("history")}</h2>
            {log.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noMessages")}</p> : (
              <Table>
                <caption className="sr-only">{t("history")}</caption>
                <THead><TR><TH>{t("when")}</TH><TH>{t("academy")}</TH><TH>{t("contact")}</TH><TH>{t("channel")}</TH><TH>{t("message")}</TH><TH><span className="sr-only">{t("actions")}</span></TH></TR></THead>
                <TBody>{log.map((m) => (
                  <TR key={m.id}>
                    <TD className="whitespace-nowrap">{fmtWhen(m.createdAt, locale)}<span className="block text-xs text-muted-foreground">{m.staffName ?? ""}</span></TD>
                    <TD>{m.academyEn ? academyName(m.academyEn, m.academyAr, locale) : "—"}</TD>
                    <TD>{m.contactName ?? "—"}<span className="block text-xs text-muted-foreground" dir="ltr">{m.contactPhone ?? m.contactEmail ?? ""}</span></TD>
                    <TD><Badge tone={m.direction === "inbound" ? "info" : "neutral"}>{t(`channels.${m.channel}`)} · {t(m.direction)}</Badge></TD>
                    <TD className="max-w-md"><span className="line-clamp-2 whitespace-pre-line text-sm" dir="auto">{m.subject ? <strong>{m.subject} — </strong> : null}{m.body}</span></TD>
                    <TD className="whitespace-nowrap">
                      {m.channel === "whatsapp" && m.contactPhone ? <a className={linkBtn} target="_blank" rel="noopener noreferrer" href={whatsappHref(m.contactPhone, m.body)}>{t("openWhatsapp")}</a> : null}
                      {m.channel === "email" && m.contactEmail ? <a className={linkBtn} href={mailtoHref(m.contactEmail, m.subject, m.body)}>{t("openEmail")}</a> : null}
                    </TD>
                  </TR>))}
                </TBody>
              </Table>
            )}
          </Panel>
        </>
      ) : (
        <Panel>
          {templates.length === 0 ? <p className="p-4 text-sm text-muted-foreground">{t("noTemplates")}</p> : (
            <Table>
              <caption className="sr-only">{t("tabTemplates")}</caption>
              <THead><TR><TH>{t("templateName")}</TH><TH>{t("channel")}</TH><TH>{t("message")}</TH>{manage ? <TH>{t("actions")}</TH> : null}</TR></THead>
              <TBody>{templates.map((x) => (
                <TR key={x.id} className={x.active ? undefined : "opacity-60"}>
                  <TD className="font-medium">{x.name}</TD>
                  <TD>{x.channel === "any" ? t("anyChannel") : t(`channels.${x.channel}`)}</TD>
                  <TD className="max-w-lg"><span className="line-clamp-3 whitespace-pre-line text-sm">{x.bodyEn}</span>{x.bodyAr ? <span className="mt-1 block line-clamp-2 text-sm" dir="rtl">{x.bodyAr}</span> : null}</TD>
                  {manage ? <TD>
                    <EngagementForm op="template.active" back="app/academies/communications?tab=templates" locale={locale}>
                      <input type="hidden" name="templateId" value={x.id} /><input type="hidden" name="active" value={x.active ? "0" : "1"} />
                      <button type="submit" className={smallBtn}>{x.active ? t("retire") : t("reactivate")}</button>
                    </EngagementForm>
                  </TD> : null}
                </TR>))}
              </TBody>
            </Table>
          )}
          {manage ? (
            <EngagementForm op="template.create" back="app/academies/communications?tab=templates" locale={locale} className="grid gap-3 border-t p-3" label={t("newTemplate")}>
              <h2 className="font-medium">{t("newTemplate")}</h2>
              <div className={formGrid}>
                <TextField id="tp-name" name="name" label={t("templateName")} required maxLength={80} />
                <Field label={t("channel")} htmlFor="tp-channel">
                  <Select id="tp-channel" name="channel" defaultValue="any">
                    <option value="any">{t("anyChannel")}</option><option value="whatsapp">{t("channels.whatsapp")}</option><option value="email">{t("channels.email")}</option>
                  </Select>
                </Field>
                <TextField id="tp-subject" name="subject" label={t("subjectEmail")} maxLength={200} className="sm:col-span-2" />
              </div>
              <Field label={t("bodyEn")} htmlFor="tp-en" hint={t("placeholdersHint")}><textarea id="tp-en" name="bodyEn" required maxLength={4000} className={textarea} /></Field>
              <Field label={t("bodyAr")} htmlFor="tp-ar"><textarea id="tp-ar" name="bodyAr" maxLength={4000} className={textarea} dir="rtl" /></Field>
              <div><button type="submit" className={submitBtn}>{t("createTemplate")}</button></div>
            </EngagementForm>
          ) : null}
        </Panel>
      )}
      <p className="text-xs text-muted-foreground">{t("commsFootnote")}</p>
    </div>
  );
}
