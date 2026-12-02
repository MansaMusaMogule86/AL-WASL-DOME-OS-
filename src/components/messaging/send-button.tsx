import { getTranslations } from "next-intl/server";
import { can, type StaffActor } from "@/lib/auth/actor";
import { sendMessageAction } from "@/modules/messaging/server/actions";
import { canSend, deliveryState, deliveryStatusOf } from "@/modules/messaging/server/send";

/** D-066: "Send now" for a logged outbound message, when the venue switched the channel on and the server has the keys. */
export async function SendButton({ actor, locale, communicationId, channel, back, sendError }: {
  actor: StaffActor; locale: "en" | "ar"; communicationId: string; channel: string; back: string; sendError?: string;
}) {
  if (!can(actor, "communications.manage") || !/^[0-9a-f-]{36}$/.test(communicationId)) return null;
  const state = await deliveryState(actor);
  if (!canSend(state, channel)) return null;
  const t = await getTranslations("delivery");
  const st = await deliveryStatusOf(actor, communicationId);
  if (st?.status === "sent") return <span className="ms-2 text-sm font-medium text-success" data-testid="delivery-sent">{t("sentBySystem")}</span>;
  return (
    <span className="ms-2 inline-flex flex-wrap items-center gap-2">
      <form action={sendMessageAction} className="inline">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="communicationId" value={communicationId} />
        <button type="submit" className="inline-flex h-8 items-center rounded-control bg-brand px-3 text-sm font-semibold text-brand-foreground" data-testid="delivery-send">
          {channel === "email" ? t("sendEmail") : t("sendWhatsapp")}
        </button>
      </form>
      {sendError || st?.error ? <span className="text-xs text-danger" dir="ltr">{sendError || st?.error}</span> : null}
    </span>
  );
}
