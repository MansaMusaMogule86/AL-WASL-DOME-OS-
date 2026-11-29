"use server";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { asCurrentUser, authorize } from "@/lib/auth/actor";
import { parseBusinessDate, zonedTimeToInstant } from "@/lib/dates";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { localeField } from "@/modules/authentication/schemas";
import { BULK_IDLE, BULK_MAX_CHARS, parseBulk, type BulkRowResult, type BulkState } from "../bulk";
import { errorKey } from "../errors";
import { listResources } from "./service";

class Rollback extends Error {}

const instant = (d: string, t: string) => zonedTimeToInstant(parseBusinessDate(d), t).toISOString();

/**
 * Dry-run or commit a reviewed batch. Every row goes through app.create_booking inside ONE transaction, each under a
 * savepoint so a failing row cannot poison the others. Preview always rolls back. Commit is all-or-nothing unless
 * "skip failing rows" was chosen. Idempotency keys derive from the batch content + line, so retrying the same batch
 * returns the same bookings instead of duplicating them. Bookings keep the engine's price snapshot and audit trail.
 */
export async function bulkAction(_prev: BulkState, form: FormData): Promise<BulkState> {
  const locale = localeField.parse(form.get("locale"));
  const actor = await authorize(locale, "bookings.create");
  if (!(await checkRateLimit("mutation", actor.userId))) return { ...BULK_IDLE, phase: "failed", error: "rateLimited" };
  const text = String(form.get("batch") ?? "");
  if (!text.trim() || text.length > BULK_MAX_CHARS) return { ...BULK_IDLE, phase: "failed", error: "validation" };
  const commit = form.get("intent") === "commit";
  const skipFailures = form.get("skipFailures") === "on";
  const parsed = parseBulk(text);
  if (parsed.tooMany) return { ...BULK_IDLE, phase: "failed", error: "tooManyRows", parseErrors: parsed.errors };

  const resources = await listResources(actor);
  const byCode = new Map(resources.map((r) => [r.code.toUpperCase(), r.id]));
  const batch = createHash("sha256").update(text.trim()).digest("hex").slice(0, 16);
  const rows: BulkRowResult[] = [];
  const sorted = () => rows.sort((a, b) => a.line - b.line);

  try {
    await asCurrentUser(actor.claims, async (tx) => {
      for (const r of parsed.rows) {
        const resourceId = byCode.get(r.resource.toUpperCase());
        if (!resourceId) {
          rows.push({ line: r.line, ok: false, error: "unknownResource" });
          continue;
        }
        try {
          await tx.transaction(async (sp) => {
            const [created] = (await sp.execute(
              sql`select app.create_booking(${resourceId}::uuid, ${instant(r.date, r.start)}::timestamptz, ${instant(r.date, r.end)}::timestamptz,
                    'customer', 'reception', null::int, ${`bulk:${batch}:${r.line}`}, ${r.name ?? null}, ${r.phone ?? null}, null, null) as id`,
            )) as unknown as { id: string }[];
            const [info] = (await sp.execute(
              sql`select reference, price_total_minor::text as price, currency from app.bookings where id = ${created!.id}::uuid`,
            )) as unknown as { reference: string; price: string; currency: string }[];
            rows.push({ line: r.line, ok: true, reference: info!.reference, priceMinor: info!.price, currency: info!.currency });
          });
        } catch (e) {
          rows.push({ line: r.line, ok: false, error: errorKey(e) });
        }
      }
      const failed = rows.some((x) => !x.ok) || parsed.errors.length > 0;
      if (!commit || (failed && !skipFailures)) throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) return { ...BULK_IDLE, phase: "failed", error: errorKey(e) };
    if (!commit) return { phase: "preview", parseErrors: parsed.errors, rows: sorted(), created: 0 };
    // Atomic commit refused: nothing was written. Show which rows blocked it; passing rows were NOT created.
    return {
      phase: "failed",
      error: "atomicRolledBack",
      parseErrors: parsed.errors,
      rows: sorted().map((x) => (x.ok ? { line: x.line, ok: true } : x)),
      created: 0,
    };
  }
  revalidatePath(`/${locale}/app`, "layout");
  sorted();
  return { phase: "committed", parseErrors: parsed.errors, rows, created: rows.filter((x) => x.ok).length };
}
