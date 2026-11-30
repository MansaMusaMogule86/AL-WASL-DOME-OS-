import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { UUID_RE } from "@/components/bookings/ops-ui";
import { PrintButton } from "@/components/sports/print-button";
import { TicketShare } from "@/components/sports/ticket-share";
import { isLocale } from "@/i18n/config";
import { authorize } from "@/lib/auth/actor";
import { getMembershipCard } from "@/modules/customers/server/queries";

export async function generateMetadata() {
  return { title: (await getTranslations("customers"))("digitalCard") };
}

/** Digital member card: the QR encodes only the card number (M-XXXXXXXX). Save, share (AirDrop…) or print. */
export default async function MemberCardPage({ params }: { params: Promise<{ id: string }> }) {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "customers.read");
  const t = await getTranslations("customers");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const m = await getMembershipCard(actor, id);
  if (!m || !/^M-[A-Z0-9]{8}$/.test(m.cardNumber)) notFound();
  const qr = await QRCode.toDataURL(m.cardNumber, { errorCorrectionLevel: "M", margin: 1, width: 400 });
  const plan = locale === "ar" && m.planAr ? m.planAr : m.planEn;

  return (
    <div className="grid w-full min-w-0 justify-items-center gap-4">
      <div className="flex w-full max-w-sm flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/${locale}/app/customers/${m.customerId}`} className="text-sm underline-offset-4 hover:underline">← {m.name}</Link>
        <div className="flex flex-wrap gap-2">
          <TicketShare dataUrl={qr} code={m.cardNumber} text={`${t("cardTitle")} · ${m.name} · ${m.cardNumber}`} />
          <PrintButton label={t("print")} />
        </div>
      </div>
      <section aria-label={t("digitalCard")} className="grid w-full max-w-sm gap-4 overflow-hidden rounded-[20px] border bg-[#0b0b0b] p-6 text-white shadow-lg"
               style={{ borderColor: m.color ?? "#ffdd00" }}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-[#ffdd00]">{t("cardTitle")}</span>
          <span className="rounded-full px-2 py-0.5 text-xs font-semibold text-black" style={{ background: m.color ?? "#ffdd00" }}>{plan}</span>
        </div>
        <p className="text-xl font-semibold">{m.name}</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        <img src={qr} alt={t("qrAlt", { code: m.cardNumber })} width={200} height={200} className="justify-self-center rounded-xl bg-white p-2" />
        <p className="text-center font-mono tracking-widest" dir="ltr">{m.cardNumber}</p>
        <p className="text-center text-xs text-white/70" dir="ltr">{m.startsOn} → {m.endsOn}{m.status === "cancelled" ? ` · ${t("cancelled")}` : ""}</p>
      </section>
    </div>
  );
}
