/** D-065: Stripe client — live-key guard, form encoding, webhook signature verification, Checkout request shape. */
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createCheckoutSession, formEncode, stripeConfig, verifyWebhook } from "@/modules/payments/stripe";

const KEY = ["sk", "test", "abcdefghijklmnopqrstuvwx"].join("_");
const LIVE = ["sk", "live", "abcdefghijklmnopqrstuvwx"].join("_");
const HOOK = ["whsec", "abcdefghijklmnopqrstuvwx"].join("_");

describe("stripe", () => {
  it("accepts sandbox keys; refuses live keys without the owner's written authorization", () => {
    expect(stripeConfig({ STRIPE_SECRET_KEY: KEY, STRIPE_WEBHOOK_SECRET: HOOK })).toMatchObject({ live: false });
    expect(stripeConfig({ STRIPE_SECRET_KEY: LIVE, STRIPE_WEBHOOK_SECRET: HOOK })).toBeNull();
    expect(stripeConfig({ STRIPE_SECRET_KEY: LIVE, STRIPE_WEBHOOK_SECRET: HOOK, STRIPE_LIVE_AUTHORIZED: "yes" })).toMatchObject({ live: true });
    expect(stripeConfig({ STRIPE_SECRET_KEY: KEY })).toBeNull();
    expect(stripeConfig({ STRIPE_SECRET_KEY: "pk_test_x", STRIPE_WEBHOOK_SECRET: HOOK })).toBeNull();
  });

  it("form-encodes nested objects and arrays the Stripe way", () => {
    expect(formEncode({ a: 1, b: { c: "x y" }, d: [{ e: 2 }], f: undefined })).toBe("a=1&b%5Bc%5D=x%20y&d%5B0%5D%5Be%5D=2");
  });

  it("verifies v1 signatures within the tolerance only", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { id: "cs_test_1" } } });
    const t = 1_800_000_000;
    const sig = createHmac("sha256", HOOK).update(`${t}.${payload}`).digest("hex");
    expect(verifyWebhook(payload, `t=${t},v1=${sig}`, HOOK, t)?.id).toBe("evt_1");
    expect(verifyWebhook(payload, `t=${t},v0=x,v1=${"0".repeat(64)},v1=${sig}`, HOOK, t)?.id).toBe("evt_1");   // any matching v1
    expect(verifyWebhook(payload, `t=${t},v1=${sig}`, HOOK, t + 301)).toBeNull();                              // replay window
    expect(verifyWebhook(`${payload} `, `t=${t},v1=${sig}`, HOOK, t)).toBeNull();                              // tampered body
    expect(verifyWebhook(payload, `t=${t},v1=${sig}`, `${HOOK}x`, t)).toBeNull();                              // wrong secret
    expect(verifyWebhook(payload, null, HOOK, t)).toBeNull();
  });

  it("creates a hosted Checkout Session with an idempotency key and the exact amount", async () => {
    const f = vi.fn(async (...args: [string | URL | Request, RequestInit?]) =>
      (void args, new Response(JSON.stringify({ id: "cs_test_abc", url: "https://checkout.stripe.com/c/pay/cs_test_abc", expires_at: 1_800_001_860 }), { status: 200 })));
    const s = await createCheckoutSession({ secretKey: KEY, webhookSecret: HOOK, live: false }, {
      idempotencyKey: "alwasl-1", amountMinor: 20000n, currency: "AED", name: "Booking BK-1", email: "a@b.co", locale: "en",
      successUrl: "https://x/ok", cancelUrl: "https://x/no", expiresAt: new Date(1_800_001_860_000), metadata: { online_payment_id: "p1" },
    }, f as unknown as typeof fetch);
    expect(s.id).toBe("cs_test_abc");
    const init = f.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>)["idempotency-key"]).toBe("alwasl-1");
    const body = new URLSearchParams(String(init.body));
    expect([body.get("mode"), body.get("line_items[0][price_data][unit_amount]"), body.get("line_items[0][price_data][currency]"),
      body.get("metadata[online_payment_id]"), body.get("expires_at")]).toEqual(["payment", "20000", "aed", "p1", "1800001860"]);
    const bad = vi.fn(async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 400 }));
    await expect(createCheckoutSession({ secretKey: KEY, webhookSecret: HOOK, live: false }, {
      idempotencyKey: "k", amountMinor: 1n, currency: "AED", name: "x", locale: "en", successUrl: "https://x", cancelUrl: "https://x",
      expiresAt: new Date(), metadata: {} }, bad as unknown as typeof fetch)).rejects.toThrow("nope");
  });
});
