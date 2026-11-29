"use client";

import { CameraIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/**
 * Camera scanning for the door desk. Uses the browser's built-in BarcodeDetector (Chrome/Edge on Android and desktop);
 * where it is missing (e.g. Safari) the button explains that and staff type the code — nothing is faked.
 * A detected TK- code is put into the form's code field and the form is submitted (same server action as typing).
 */
export function TicketScanner({ inputId }: { inputId: string }) {
  const t = useTranslations("sports.ticketing");
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "scanning" | "unsupported" | "denied">("idle");

  useEffect(() => {
    if (state !== "scanning") return;
    const Ctor = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor) return;
    let stream: MediaStream | undefined;
    let stop = false;
    const detector = new Ctor({ formats: ["qr_code"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        while (!stop) {
          const codes = await detector.detect(video.current).catch(() => []);
          const hit = codes.map((c) => c.rawValue.trim().toUpperCase()).find((v) => /^TK-[A-Z0-9]{8}$/.test(v));
          if (hit) {
            const input = document.getElementById(inputId) as HTMLInputElement | null;
            if (input) {
              input.value = hit;
              input.form?.requestSubmit();
            }
            stop = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setState("denied");
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [state, inputId]);

  const start = () => {
    const supported = "BarcodeDetector" in globalThis && !!navigator.mediaDevices?.getUserMedia;
    setState(supported ? "scanning" : "unsupported");
  };

  return (
    <div ref={box} className="grid gap-2">
      {state === "scanning" ? (
        <div className="relative w-full max-w-sm overflow-hidden rounded-panel border bg-black">
          <video ref={video} className="aspect-square w-full object-cover" muted playsInline aria-label={t("cameraView")} />
          <button type="button" onClick={() => setState("idle")} className="absolute end-2 top-2 rounded-full bg-background/90 p-1.5" aria-label={t("stopScan")}>
            <XIcon className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        <button type="button" onClick={start} className="inline-flex h-9 w-fit items-center gap-2 rounded-control border border-input bg-background px-3 text-sm font-medium hover:bg-muted">
          <CameraIcon className="size-4" aria-hidden />{t("scan")}
        </button>
      )}
      {state === "unsupported" ? <p role="status" className="text-xs text-muted-foreground">{t("scanUnsupported")}</p> : null}
      {state === "denied" ? <p role="status" className="text-xs text-danger">{t("scanDenied")}</p> : null}
    </div>
  );
}
