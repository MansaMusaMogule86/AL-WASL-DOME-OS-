/**
 * D-066: outbound providers (plain fetch, no SDKs). Configuration (server only; nothing is sent without it AND the venue's
 * switch in Settings):
 *   RESEND_API_KEY, MAIL_FROM ("Al Wasl Dome <bookings@your-domain>", a domain verified in Resend)
 *   WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_API_VERSION (Graph API version, default v22.0)
 */
export interface MessagingEnv {
  RESEND_API_KEY?: string; MAIL_FROM?: string;
  WHATSAPP_ACCESS_TOKEN?: string; WHATSAPP_PHONE_NUMBER_ID?: string; WHATSAPP_API_VERSION?: string;
}
export type SendResult = { ok: true; id: string } | { ok: false; error: string };

export const emailReady = (env: MessagingEnv) => Boolean(env.RESEND_API_KEY?.trim() && env.MAIL_FROM?.trim());
export const whatsappReady = (env: MessagingEnv) => Boolean(env.WHATSAPP_ACCESS_TOKEN?.trim() && /^\d{5,30}$/.test(env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? ""));

const short = (s: string) => s.replace(/\s+/g, " ").slice(0, 300);

export async function sendEmail(env: MessagingEnv, m: { to: string; subject: string; text: string }, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  if (!emailReady(env)) return { ok: false, error: "e-mail provider not configured" };
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.MAIL_FROM!.trim(), to: [m.to], subject: m.subject, text: m.text }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (res.ok && json.id) return { ok: true, id: json.id };
    return { ok: false, error: short(`resend ${res.status}: ${json.message ?? json.name ?? "error"}`) };
  } catch (e) {
    return { ok: false, error: short(`resend: ${(e as Error).name}`) };
  }
}

type WhatsAppBody =
  | { kind: "text"; text: string }
  | { kind: "template"; name: string; lang: string; params: string[] };

export async function sendWhatsApp(env: MessagingEnv, to: string, body: WhatsAppBody, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  if (!whatsappReady(env)) return { ok: false, error: "WhatsApp provider not configured" };
  const version = /^v\d{2}\.\d$/.test(env.WHATSAPP_API_VERSION ?? "") ? env.WHATSAPP_API_VERSION! : "v22.0";
  const payload = body.kind === "text"
    ? { messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { preview_url: false, body: body.text } }
    : { messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "template",
        template: { name: body.name, language: { code: body.lang }, components: [{ type: "body", parameters: body.params.map((p) => ({ type: "text", text: p.slice(0, 1000) })) }] } };
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${version}/${env.WHATSAPP_PHONE_NUMBER_ID!.trim()}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN!.trim()}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { code?: number; message?: string } };
    const id = json.messages?.[0]?.id;
    if (res.ok && id) return { ok: true, id };
    const code = json.error?.code;
    // 131047: more than 24 h since the customer's last message — Meta accepts only approved templates then.
    return { ok: false, error: short(code === 131047 ? "whatsapp 131047: outside the 24-hour window — use an approved template or the staff's own WhatsApp"
      : `whatsapp ${res.status}${code ? ` ${code}` : ""}: ${json.error?.message ?? "error"}`) };
  } catch (e) {
    return { ok: false, error: short(`whatsapp: ${(e as Error).name}`) };
  }
}
