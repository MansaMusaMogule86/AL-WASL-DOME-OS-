import "server-only";
import { sql } from "drizzle-orm";
import { asCustomer, type CustomerActor } from "./auth";

type Row = Record<string, unknown>;
const iso = (v: unknown) => new Date(String(v)).toISOString();
const run = async (c: CustomerActor, q: ReturnType<typeof sql>) => (await asCustomer(c, (tx) => tx.execute(q))) as unknown as Row[];

export interface PortalMe {
  customer: { id: string; full_name: string; phone: string | null; email: string | null; date_of_birth: string | null; marketing_consent: boolean };
  settings: { booking_days: number; max_active: number; cancel_hours: number; welcome_en: string | null; welcome_ar: string | null };
  memberships: { id: string; plan_en: string; plan_ar: string | null; color: string | null; starts_on: string; ends_on: string; status: string; card_number: string | null; card_id: string | null }[];
  packages: { name_en: string; name_ar: string | null; remaining: number; expires_on: string; status: string }[];
  family: { relation: string; side: "dependent" | "guardian"; name: string }[];
  loyalty_points: number;
  credit_minor: number | string;
}

export async function portalMe(c: CustomerActor): Promise<PortalMe> {
  const [r] = await run(c, sql`select app.portal_me(${c.venue.organizationId}::uuid) as me`);
  return r!.me as PortalMe;
}

export async function portalResources(c: CustomerActor) {
  return (await run(c, sql`select * from app.portal_resources(${c.venue.organizationId}::uuid)`)).map((r) => ({
    id: String(r.id), code: String(r.code), nameEn: String(r.name_en), nameAr: String(r.name_ar), facilityEn: String(r.facility_en),
    facilityAr: String(r.facility_ar), slotMinutes: Number(r.slot_minutes), minMinutes: Number(r.min_minutes), maxMinutes: Number(r.max_minutes),
    capacity: r.capacity_players == null ? null : Number(r.capacity_players),
  }));
}

export async function portalAvailability(c: CustomerActor, resourceId: string, date: string) {
  return (await run(c, sql`select * from app.portal_availability(${resourceId}::uuid, ${date}::date)`)).map((r) => ({
    start: iso(r.slot_start), end: iso(r.slot_end), status: String(r.status), priceMinor: r.price_minor == null ? null : String(r.price_minor), currency: String(r.currency),
  }));
}

export async function portalBookings(c: CustomerActor) {
  return (await run(c, sql`select * from app.portal_bookings(${c.venue.organizationId}::uuid)`)).map((r) => ({
    id: String(r.id), reference: String(r.reference), status: String(r.status), resourceEn: String(r.resource_en), resourceAr: String(r.resource_ar),
    start: iso(r.starts_at), end: iso(r.ends_at), priceMinor: String(r.price_minor), paidMinor: String(r.paid_minor), currency: String(r.currency),
    channel: String(r.channel), canCancel: Boolean(r.can_cancel),
  }));
}

export async function portalInvoices(c: CustomerActor) {
  return (await run(c, sql`select * from app.portal_invoices(${c.venue.organizationId}::uuid)`)).map((r) => ({
    id: String(r.id), number: String(r.number), issueDate: String(r.issue_date).slice(0, 10), totalMinor: String(r.total_minor), vatMinor: String(r.vat_minor),
    currency: String(r.currency), status: String(r.status), bookingReference: (r.booking_reference as string | null) ?? null,
  }));
}

/** D-065: venue payment mode (off | optional | required). */
export async function portalPaymentMode(c: CustomerActor): Promise<"off" | "optional" | "required"> {
  const [r] = await run(c, sql`select app.portal_payment_mode(${c.venue.organizationId}::uuid) as m`);
  const m = String(r?.m ?? "off");
  return m === "optional" || m === "required" ? m : "off";
}
