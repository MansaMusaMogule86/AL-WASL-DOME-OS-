import "server-only";
import { sql } from "drizzle-orm";
import { serverEnv } from "@/config/env.server";
import { asCurrentUser, type StaffActor } from "@/lib/auth/actor";
import type { CustomerActor } from "@/modules/portal/server/auth";
import { emailReady, sendEmail, sendWhatsApp, whatsappReady, type SendResult } from "../providers";

type Row = Record<string, unknown>;

/** D-066: delivery switches of the actor's venue + which providers the server has. */
export async function deliveryState(actor: StaffActor) {
  const rows = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select * from app.delivery_settings
    where organization_id = ${actor.organization.organizationId}::uuid`))) as unknown as Row[];
  const r = rows[0] ?? {};
  const env = serverEnv();
  return {
    emailEnabled: Boolean(r.email_enabled), whatsappEnabled: Boolean(r.whatsapp_enabled), bookingConfirmations: Boolean(r.booking_confirmations),
    whatsappTemplate: (r.whatsapp_template as string | null) ?? "", whatsappTemplateLang: String(r.whatsapp_template_lang ?? "en"),
    emailReady: emailReady(env), whatsappReady: whatsappReady(env),
  };
}

export const canSend = (s: Awaited<ReturnType<typeof deliveryState>>, channel: string) =>
  channel === "email" ? s.emailEnabled && s.emailReady : channel === "whatsapp" ? s.whatsappEnabled && s.whatsappReady : false;

/** Sends one logged outbound message (staff). Returns "sent" or a translation key / provider reason. */
export async function sendLogged(actor: StaffActor, communicationId: string): Promise<{ ok: boolean; error?: string }> {
  const [m] = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select * from app.delivery_prepare(${communicationId}::uuid)`))) as unknown as Row[];
  if (!m) return { ok: false, error: "notFound" };
  const env = serverEnv();
  const res: SendResult = m.channel === "email"
    ? await sendEmail(env, { to: String(m.to_address), subject: String(m.subject ?? ""), text: String(m.body) })
    : await sendWhatsApp(env, String(m.to_address), { kind: "text", text: String(m.body) });
  await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select app.record_delivery(${communicationId}::uuid,
    ${m.channel === "email" ? "resend" : "whatsapp_cloud"}, ${res.ok ? "sent" : "failed"}, ${res.ok ? res.id : null}, ${res.ok ? null : res.error})`));
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

/** Best-effort booking confirmation for a customer's own portal booking (text generated in SQL). Never throws. */
export async function sendPortalConfirmation(c: CustomerActor, bookingId: string, locale: "en" | "ar") {
  try {
    const env = serverEnv();
    if (!emailReady(env) && !whatsappReady(env)) return;
    const rows = (await asCurrentUser(c.claims, (tx) => tx.execute(sql`select * from app.portal_confirmation(${bookingId}::uuid, ${locale})`))) as unknown as Row[];
    for (const m of rows) {
      const res: SendResult = m.channel === "email"
        ? await sendEmail(env, { to: String(m.to_address), subject: String(m.subject), text: String(m.body) })
        : await sendWhatsApp(env, String(m.to_address), { kind: "template", name: String(m.template), lang: String(m.template_lang),
            params: (m.params as string[]).map(String) });
      await asCurrentUser(c.claims, (tx) => tx.execute(sql`select app.record_delivery(${String(m.communication_id)}::uuid,
        ${m.channel === "email" ? "resend" : "whatsapp_cloud"}, ${res.ok ? "sent" : "failed"}, ${res.ok ? res.id : null}, ${res.ok ? null : res.error})`));
    }
  } catch (e) {
    console.error("[messaging] confirmation failed", (e as Error).message);
  }
}

/** Latest delivery of one message (sent wins over failed). */
export async function deliveryStatusOf(actor: StaffActor, communicationId: string) {
  const [r] = (await asCurrentUser(actor.claims, (tx) => tx.execute(sql`select * from app.delivery_status(${actor.organization.organizationId}::uuid,
    array[${communicationId}]::uuid[])`))) as unknown as Row[];
  return r ? { status: String(r.status), error: (r.error as string | null) ?? null } : null;
}
