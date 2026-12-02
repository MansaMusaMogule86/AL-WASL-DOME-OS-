/** D-066: messaging providers — off without configuration, request shapes, Meta 24-hour window error. */
import { describe, expect, it, vi } from "vitest";
import { emailReady, sendEmail, sendWhatsApp, whatsappReady } from "@/modules/messaging/providers";

const env = { RESEND_API_KEY: "re_demo_key_123456", MAIL_FROM: "Al Wasl <b@example.com>", WHATSAPP_ACCESS_TOKEN: "EAAdemo123456", WHATSAPP_PHONE_NUMBER_ID: "123456789" };
type F = (...a: [string | URL | Request, RequestInit?]) => Promise<Response>;

describe("messaging providers", () => {
  it("are off until configured", async () => {
    expect([emailReady({}), whatsappReady({ WHATSAPP_ACCESS_TOKEN: "x", WHATSAPP_PHONE_NUMBER_ID: "abc" })]).toEqual([false, false]);
    expect(await sendEmail({}, { to: "a@b.co", subject: "s", text: "t" })).toEqual({ ok: false, error: "e-mail provider not configured" });
  });

  it("sends e-mail through Resend", async () => {
    const f = vi.fn<F>(async () => new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    expect(await sendEmail(env, { to: "a@b.co", subject: "Hi", text: "Body" }, f as unknown as typeof fetch)).toEqual({ ok: true, id: "em_1" });
    expect(String(f.mock.calls[0]![0])).toBe("https://api.resend.com/emails");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ from: env.MAIL_FROM, to: ["a@b.co"], subject: "Hi", text: "Body" });
    const bad = vi.fn<F>(async () => new Response(JSON.stringify({ message: "domain not verified" }), { status: 403 }));
    expect(await sendEmail(env, { to: "a@b.co", subject: "Hi", text: "Body" }, bad as unknown as typeof fetch)).toEqual({ ok: false, error: "resend 403: domain not verified" });
  });

  it("sends WhatsApp text and templates; explains the 24-hour window", async () => {
    const f = vi.fn<F>(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }), { status: 200 }));
    expect(await sendWhatsApp(env, "+971501234567", { kind: "text", text: "Hi" }, f as unknown as typeof fetch)).toEqual({ ok: true, id: "wamid.1" });
    expect(String(f.mock.calls[0]![0])).toBe("https://graph.facebook.com/v22.0/123456789/messages");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toMatchObject({ to: "971501234567", type: "text", text: { body: "Hi" } });
    await sendWhatsApp(env, "+971501234567", { kind: "template", name: "booking_confirmed", lang: "en", params: ["A", "BK-1"] }, f as unknown as typeof fetch);
    expect(JSON.parse(String(f.mock.calls[1]![1]!.body)).template).toEqual({ name: "booking_confirmed", language: { code: "en" },
      components: [{ type: "body", parameters: [{ type: "text", text: "A" }, { type: "text", text: "BK-1" }] }] });
    const window = vi.fn<F>(async () => new Response(JSON.stringify({ error: { code: 131047, message: "Re-engagement message" } }), { status: 400 }));
    const r = await sendWhatsApp(env, "+971501234567", { kind: "text", text: "Hi" }, window as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("24-hour window");
  });
});
