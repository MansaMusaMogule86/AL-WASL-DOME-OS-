/**
 * D-065: minimal Stripe client (plain fetch, no SDK): create a hosted Checkout Session and verify webhook signatures.
 * Card data never touches this system. Configuration (server only):
 *   STRIPE_SECRET_KEY        sk_test_… (sandbox). A live key (sk_live_…) is refused unless
 *   STRIPE_LIVE_AUTHORIZED   is exactly "yes" — the owner's written go-live authorization (CLAUDE.md rule 13).
 *   STRIPE_WEBHOOK_SECRET    whsec_… for POST /api/v1/payments/stripe/webhook
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface StripeConfig { secretKey: string; webhookSecret: string; live: boolean }
export class StripeError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function stripeConfig(env: { STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string; STRIPE_LIVE_AUTHORIZED?: string }): StripeConfig | null {
  const key = env.STRIPE_SECRET_KEY?.trim();
  const hook = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!key || !hook || !hook.startsWith("whsec_")) return null;
  if (key.startsWith("sk_test_") || key.startsWith("rk_test_")) return { secretKey: key, webhookSecret: hook, live: false };
  if ((key.startsWith("sk_live_") || key.startsWith("rk_live_")) && env.STRIPE_LIVE_AUTHORIZED === "yes") return { secretKey: key, webhookSecret: hook, live: true };
  return null;
}

/** application/x-www-form-urlencoded with Stripe's bracket notation for nested objects. */
export function formEncode(obj: Record<string, unknown>, prefix = ""): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => parts.push(typeof item === "object" ? formEncode(item as Record<string, unknown>, `${key}[${i}]`) : `${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(String(item))}`));
    else if (typeof v === "object") parts.push(formEncode(v as Record<string, unknown>, key));
    else parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return parts.filter(Boolean).join("&");
}

export interface CheckoutInput {
  idempotencyKey: string; amountMinor: bigint; currency: string; name: string; description?: string; email?: string | null;
  successUrl: string; cancelUrl: string; expiresAt: Date; metadata: Record<string, string>; locale: "en" | "ar";
}

export async function createCheckoutSession(cfg: StripeConfig, i: CheckoutInput, fetchImpl: typeof fetch = fetch) {
  const body = formEncode({
    mode: "payment",
    success_url: i.successUrl,
    cancel_url: i.cancelUrl,
    client_reference_id: i.metadata.online_payment_id,
    customer_email: i.email ?? undefined,
    expires_at: Math.floor(i.expiresAt.getTime() / 1000),
    locale: i.locale === "ar" ? "auto" : "en",
    payment_method_types: ["card"],
    line_items: [{ quantity: 1, price_data: { currency: i.currency.toLowerCase(), unit_amount: i.amountMinor.toString(),
      product_data: { name: i.name, description: i.description } } }],
    metadata: i.metadata,
    payment_intent_data: { metadata: i.metadata },
  });
  const res = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.secretKey}`, "content-type": "application/x-www-form-urlencoded", "idempotency-key": i.idempotencyKey },
    body,
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; url?: string; expires_at?: number; error?: { message?: string } };
  if (!res.ok || !json.id || !json.url) throw new StripeError(res.status, json.error?.message ?? "checkout session failed");
  return { id: json.id, url: json.url, expiresAt: new Date((json.expires_at ?? Math.floor(i.expiresAt.getTime() / 1000)) * 1000) };
}

/** Verifies the Stripe-Signature header (v1 = HMAC-SHA256 of "t.payload"); returns the parsed event or null. */
export function verifyWebhook(payload: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300) {
  if (!header) return null;
  const t = Number(header.split(",").find((p) => p.startsWith("t="))?.slice(2));
  const sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!Number.isFinite(t) || sigs.length === 0 || Math.abs(nowSec - t) > toleranceSec) return null;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest();
  const ok = sigs.some((s) => {
    if (!/^[0-9a-f]{64}$/.test(s)) return false;
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) return null;
  try { return JSON.parse(payload) as { id: string; type: string; data: { object: Record<string, unknown> } }; } catch { return null; }
}
