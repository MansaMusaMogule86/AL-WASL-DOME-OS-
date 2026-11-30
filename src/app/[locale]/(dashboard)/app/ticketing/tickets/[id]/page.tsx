import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { Amount, UUID_RE } from "@/components/bookings/ops-ui";
import { PrintButton } from "@/components/sports/print-button";
import { TicketShare } from "@/components/sports/ticket-share";
import { SportsStatus, WhenCell } from "@/components/sports/sports-ui";
import { Panel } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { getTicket } from "@/modules/sports/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("sports.ticketing"))("ticket") };
}

/** Printable / shareable ticket with a QR code of the ticket code (the code only — no URL, no personal data). */
export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "sports.read");
  const t = await getTranslations("sports");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const ticket = await getTicket(actor, id);
  if (!ticket || !/^TK-[A-Z0-9]{8}$/.test(ticket.code)) notFound();
  // PNG data URL (CSP img-src allows data:); no HTML injection path.
  const qr = await QRCode.toDataURL(ticket.code, { errorCorrectionLevel: "M", margin: 1, width: 448, color: { dark: "#000000", light: "#ffffff" } });

  return (
    <div className="grid w-full min-w-0 justify-items-center gap-4">
      <div className="flex w-full max-w-md flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/${locale}/app/events/${ticket.eventId}`} className="text-sm underline-offset-4 hover:underline">← {ticket.title}</Link>
        <div className="flex flex-wrap gap-2">
          <TicketShare dataUrl={qr} code={ticket.code} text={`${ticket.title} · ${ticket.code}`} />
          <PrintButton label={t("ticketing.print")} />
        </div>
      </div>
      <Panel className="grid w-full max-w-md justify-items-center gap-3 p-6 text-center">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{t("ticketing.ticket")}</p>
        <h1 className="text-xl font-semibold">{ticket.title}</h1>
        <WhenCell start={ticket.start} end={ticket.end} locale={locale} />
        {/* eslint-disable-next-line @next/next/no-img-element -- a generated data URL, not an optimisable asset */}
        <img src={qr} alt={t("ticketing.qrAlt", { code: ticket.code })} width={224} height={224} className="rounded-control bg-white p-2" />
        <p className="font-mono text-lg tracking-wider" dir="ltr">{ticket.code}</p>
        <p className="font-medium">{ticket.holder}</p>
        <p className="text-sm text-muted-foreground">{ticket.type} · {ticket.priceMinor !== "0" ? <Amount minor={ticket.priceMinor} currency={ticket.currency} locale={locale} /> : t("free")}</p>
        <div className="flex gap-2"><SportsStatus value={ticket.status} /><SportsStatus value={ticket.payment} /></div>
      </Panel>
    </div>
  );
}
