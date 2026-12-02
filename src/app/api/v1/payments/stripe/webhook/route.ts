import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/config/env.server";
import { getDb } from "@/db/client";
import { stripeConfig, verifyWebhook } from "@/modules/payments/stripe";

/**
 * D-065: Stripe webhook. No user session and no same-origin check (Stripe calls it); trust comes ONLY from the signature.
 * Runs as app_server outside RLS and can call nothing but app_webhook.stripe_settle, which settles a session this system
 * opened, for exactly the stored amount (idempotent per event).
 */
export async function POST(request: NextRequest) {
  const cfg = stripeConfig(serverEnv());
  if (!cfg) return NextResponse.json({ error: "not configured" }, { status: 404 });
  const payload = await request.text();
  if (payload.length > 256_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  const event = verifyWebhook(payload, request.headers.get("stripe-signature"), cfg.webhookSecret);
  if (!event) return NextResponse.json({ error: "bad signature" }, { status: 400 });

  const o = event.data?.object ?? {};
  let kind: "paid" | "expired" | null = null;
  if ((event.type === "checkout.session.completed" && o.payment_status === "paid") || event.type === "checkout.session.async_payment_succeeded") kind = "paid";
  else if (event.type === "checkout.session.expired") kind = "expired";
  if (!kind || typeof o.id !== "string") return NextResponse.json({ received: true, ignored: event.type });
  if (o.livemode === true && !cfg.live) return NextResponse.json({ error: "live event on a test configuration" }, { status: 400 });

  const amount = typeof o.amount_total === "number" ? o.amount_total : 0;
  const currency = typeof o.currency === "string" ? o.currency : "";
  const ref = typeof o.payment_intent === "string" ? o.payment_intent : String(o.id);
  try {
    const rows = (await getDb().execute(sql`select app_webhook.stripe_settle(${o.id}, ${event.id}, ${kind}, ${amount}::bigint, ${currency}, ${ref}) as r`)) as unknown as { r: string }[];
    return NextResponse.json({ received: true, result: rows[0]?.r ?? null });
  } catch (e) {
    console.error("[stripe] settle failed", event.id, (e as Error).message);
    return NextResponse.json({ error: "retry" }, { status: 500 });   // Stripe retries
  }
}
