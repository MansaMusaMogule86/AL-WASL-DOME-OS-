"use client";

import { DownloadIcon, Share2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

/** data:image/png;base64,… → File (no fetch: CSP connect-src does not allow data: URLs). */
function toFile(dataUrl: string, name: string): File {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: "image/png" });
}

const canShareFiles = () => {
  try {
    return typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [new File([new Uint8Array(1)], "t.png", { type: "image/png" })] });
  } catch {
    return false;
  }
};

/**
 * Save the ticket QR as a PNG file, or hand it to the device share sheet (AirDrop on iPhone/Mac, WhatsApp, Mail…)
 * where the browser supports sharing files. Nothing leaves the device except through the share sheet the user picks.
 */
export function TicketShare({ dataUrl, code, text }: { dataUrl: string; code: string; text: string }) {
  const t = useTranslations("sports.ticketing");
  const shareable = useSyncExternalStore(() => () => {}, canShareFiles, () => false);
  const fileName = `${code}.png`;
  const btn = "inline-flex h-9 items-center gap-2 rounded-control border border-input bg-background px-3 text-sm font-medium hover:bg-muted";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={dataUrl} download={fileName} className={btn}>
        <DownloadIcon className="size-4" aria-hidden />{t("save")}
      </a>
      {shareable ? (
        <button type="button" className={btn}
          onClick={() => navigator.share({ files: [toFile(dataUrl, fileName)], title: code, text }).catch(() => undefined)}>
          <Share2Icon className="size-4" aria-hidden />{t("share")}
        </button>
      ) : null}
    </div>
  );
}
