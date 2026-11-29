/**
 * Bulk booking batch parser (implementation module 06). Pure and unit-tested.
 *
 * Format: one reservation per line, comma-separated:
 *   resource-code, YYYY-MM-DD, HH:MM, HH:MM [, contact name [, +E164 phone]]
 * An optional header line starting with "resource" is ignored. Quoted fields are not supported.
 * Times are Asia/Dubai wall-clock times; a row cannot cross midnight.
 */
import { DateError, parseBusinessDate } from "@/lib/dates";

export const BULK_MAX_ROWS = 100;
export const BULK_MAX_CHARS = 20_000;

export interface BulkRow {
  line: number;
  resource: string;
  date: string;
  start: string;
  end: string;
  name?: string;
  phone?: string;
}

export type BulkParseCode = "columns" | "date" | "time" | "range" | "phone" | "duplicate";
export interface BulkParseError {
  line: number;
  code: BulkParseCode;
}

export interface BulkRowResult {
  line: number;
  ok: boolean;
  /** Translation key under `bookingOps.errors` when not ok. */
  error?: string;
  reference?: string;
  priceMinor?: string;
  currency?: string;
}
export interface BulkState {
  phase: "idle" | "preview" | "committed" | "failed";
  /** Key under `bookingOps.errors` for a whole-request problem. */
  error?: string;
  parseErrors: BulkParseError[];
  rows: BulkRowResult[];
  created: number;
}
export const BULK_IDLE: BulkState = { phase: "idle", parseErrors: [], rows: [], created: 0 };

/** BR-08: a confirmed booking is "late" (possible no-show) once 15 minutes past its start. */
export const LATE_AFTER_MS = 15 * 60_000;

export function splitArrivals<T extends { status: string; start: string }>(rows: readonly T[], nowMs: number) {
  const confirmed = rows.filter((b) => b.status === "confirmed");
  const isLate = (b: T) => new Date(b.start).getTime() + LATE_AFTER_MS < nowMs;
  return {
    late: confirmed.filter(isLate),
    upcoming: confirmed.filter((b) => !isLate(b)),
    arrived: rows.filter((b) => b.status === "checked_in" || b.status === "completed"),
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE = /^\+[1-9][0-9]{6,14}$/;

export function parseBulk(text: string): { rows: BulkRow[]; errors: BulkParseError[]; tooMany: boolean } {
  const rows: BulkRow[] = [];
  const errors: BulkParseError[] = [];
  const seen = new Set<string>();
  let tooMany = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!.trim();
    if (!raw) continue;
    const line = i + 1;
    const cells = raw.split(",").map((c) => c.trim());
    if (rows.length + errors.length === 0 && /^resource$/i.test(cells[0] ?? "")) continue;
    if (rows.length + errors.length >= BULK_MAX_ROWS) {
      tooMany = true;
      break;
    }
    const [resource = "", date = "", start = "", end = "", name = "", phone = ""] = cells;
    if (cells.length < 4 || cells.length > 6 || !resource) {
      errors.push({ line, code: "columns" });
      continue;
    }
    try {
      parseBusinessDate(date);
    } catch (e) {
      if (!(e instanceof DateError)) throw e;
      errors.push({ line, code: "date" });
      continue;
    }
    if (!TIME.test(start) || !TIME.test(end)) {
      errors.push({ line, code: "time" });
      continue;
    }
    if (end <= start) {
      errors.push({ line, code: "range" });
      continue;
    }
    if (phone && !PHONE.test(phone)) {
      errors.push({ line, code: "phone" });
      continue;
    }
    const key = `${resource.toUpperCase()}|${date}|${start}|${end}`;
    if (seen.has(key)) {
      errors.push({ line, code: "duplicate" });
      continue;
    }
    seen.add(key);
    rows.push({ line, resource, date, start, end, name: name || undefined, phone: phone || undefined });
  }
  return { rows, errors, tooMany };
}
