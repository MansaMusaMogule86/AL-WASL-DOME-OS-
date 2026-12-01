"use server";

import { sql, type SQL } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { parseMajor } from "@/lib/money";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { errorKey } from "@/modules/bookings/errors";
import { asOrganizer, requireOrganizer, type OrganizerActor } from "./auth";

/** Organizer portal actions (D-051). Every op is an SQL function that re-checks organizer.portal + ownership. */
const uuid = z.uuid();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().refine((v) => { try { parseBusinessDate(v); return true; } catch { return false; } });
const phone = z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.union([z.literal(""), z.string().regex(/^\+[1-9][0-9]{6,14}$/)]))
  .transform((v) => (v === "" ? null : v));
const instant = (d: string, t: string) => zonedTimeToInstant(parseBusinessDate(d), t).toISOString();
const optMoney = z.string().trim().transform((v, ctx) => {
  if (v === "") return null;
  try { return parseMajor(v, "AED").amountMinor.toString(); } catch { ctx.addIssue({ code: "custom", message: "money" }); return z.NEVER; }
});

type Op = { schema: z.ZodType; run: (o: OrganizerActor, d: unknown) => SQL; ok: string; to: (d: unknown) => string };
const op = <S extends z.ZodType>(x: { schema: S; run: (o: OrganizerActor, d: z.output<S>) => SQL; ok: string; to: (d: z.output<S>) => string }): Op =>
  x as unknown as Op;

const OPS: Record<string, Op> = {
  "extra.request": op({
    schema: z.object({ gameId: uuid, productId: uuid, quantity: z.coerce.number().int().min(1).max(100),
      notes: z.preprocess((v) => v ?? "", z.string().trim().max(1000)).transform((v) => (v === "" ? null : v)) }),
    run: (o, d) => sql`select app.request_service(${o.organization.organizationId}::uuid, 'game', ${d.gameId}::uuid, ${d.productId}::uuid, null,
      ${d.quantity}::int, ${d.notes})`,
    ok: "extraRequested", to: (d) => `organizer/games/${d.gameId}`,
  }),
  "extra.cancel": op({
    schema: z.object({ gameId: uuid, requestId: uuid }),
    run: (_o, d) => sql`select app.update_service_request(${d.requestId}::uuid, 'cancelled', null, null)`,
    ok: "extraCancelled", to: (d) => `organizer/games/${d.gameId}`,
  }),
  "request.create": op({
    schema: z.object({ resourceId: uuid, date, startTime: hhmm, endTime: hhmm, title: z.string().trim().min(2).max(120),
      format: z.enum(["5v5", "6v6", "7v7", "9v9", "other"]), capacity: z.coerce.number().int().min(2).max(40), fee: optMoney,
      notes: z.string().trim().max(2000).transform((v) => v || null) }).refine((d) => d.endTime > d.startTime),
    run: (o, d) => sql`select app.request_game(${o.organization.organizationId}::uuid, ${d.resourceId}::uuid,
      ${instant(d.date, d.startTime)}::timestamptz, ${instant(d.date, d.endTime)}::timestamptz, ${d.title}, ${d.format}, 'open',
      ${d.capacity}, ${d.fee}::bigint, ${d.notes})`,
    ok: "requestSent", to: () => "organizer",
  }),
  "request.withdraw": op({
    schema: z.object({ requestId: uuid }),
    run: (_o, d) => sql`select app.withdraw_game_request(${d.requestId}::uuid)`,
    ok: "saved", to: () => "organizer",
  }),
  "game.register": op({
    schema: z.object({ gameId: uuid, name: z.string().trim().min(2).max(120), phone }),
    run: (_o, d) => sql`select app.register_game_player(${d.gameId}::uuid, ${d.name}, ${d.phone})`,
    ok: "playerAdded", to: (d) => `organizer/games/${d.gameId}`,
  }),
  "game.registration": op({
    schema: z.object({ gameId: uuid, registrationId: uuid, to: z.enum(["cancelled", "checked_in", "registered", "side"]),
      side: z.enum(["", "A", "B"]).optional() }),
    run: (_o, d) => sql`select app.set_game_registration(${d.registrationId}::uuid, ${d.to}, ${d.side || null})`,
    ok: "saved", to: (d) => `organizer/games/${d.gameId}`,
  }),
  "game.transition": op({
    schema: z.object({ gameId: uuid, to: z.enum(["open", "closed"]) }),
    run: (_o, d) => sql`select app.transition_game(${d.gameId}::uuid, ${d.to})`,
    ok: "saved", to: (d) => `organizer/games/${d.gameId}`,
  }),
};

const SAFE = /^organizer(\/games\/[0-9a-f-]{36})?$/;

function back(locale: string, path: string, status: Record<string, string>): never {
  const safe = SAFE.test(path) ? path : "organizer";
  revalidatePath(`/${locale}/organizer`, "layout");
  redirect(`/${locale}/${safe}?${new URLSearchParams(status)}`);
}

export async function organizerAction(form: FormData) {
  const locale = localeField.parse(form.get("locale"));
  const o = await requireOrganizer(locale);
  const ret = String(form.get("back") ?? "organizer");
  const def = OPS[String(form.get("op"))];
  if (!def) back(locale, ret, { error: "validation" });
  if (!(await checkRateLimit("mutation", o.userId))) back(locale, ret, { error: "rateLimited" });
  const input = Object.fromEntries([...form.entries()].filter(([k]) => !["locale", "back", "op"].includes(k) && !k.startsWith("$")));
  const parsed = def!.schema.safeParse(input);
  if (!parsed.success) back(locale, ret, { error: "validation" });
  let target = ret;
  let status: Record<string, string> = { ok: def!.ok };
  try {
    await asOrganizer(o, (tx) => tx.execute(def!.run(o, parsed.data)));
    target = def!.to(parsed.data);
  } catch (e) {
    status = { error: errorKey(e) };
  }
  back(locale, target, status);
}
