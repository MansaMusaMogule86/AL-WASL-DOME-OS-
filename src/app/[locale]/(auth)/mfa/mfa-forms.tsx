"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { enrollTotpAction, verifyTotpAction } from "@/modules/authentication/actions";

function CodeForm({ locale, factorId }: { locale: string; factorId: string }) {
  const t = useTranslations("mfa");
  const ta = useTranslations("auth");
  const [state, action, pending] = useActionState(verifyTotpAction, {});
  const codeError = state.fieldErrors?.code;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="factorId" value={factorId} />
      {state.error ? <Alert tone="danger">{ta(state.error)}</Alert> : null}
      <Field label={t("code")} htmlFor="code" error={codeError ? t("invalidCode") : undefined}>
        <Input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          dir="ltr"
          className="tabular text-center text-lg tracking-[0.4em]"
          aria-invalid={Boolean(codeError)}
          aria-describedby={codeError ? "code-error" : undefined}
        />
      </Field>
      <Button type="submit" disabled={pending}>
        {t("verify")}
      </Button>
    </form>
  );
}

export function MfaVerify({ locale, factorId }: { locale: string; factorId: string }) {
  return <CodeForm locale={locale} factorId={factorId} />;
}

export function MfaEnroll({ locale }: { locale: string }) {
  const t = useTranslations("mfa");
  const ta = useTranslations("auth");
  const [state, action, pending] = useActionState(enrollTotpAction, {});
  const enrolled = state.ok && state.data?.factorId;

  if (!enrolled) {
    return (
      <form action={action} className="grid gap-3">
        <input type="hidden" name="locale" value={locale} />
        {state.error ? <Alert tone="danger">{ta(state.error)}</Alert> : null}
        <Button type="submit" variant="brand" disabled={pending}>
          {t("startEnroll")}
        </Button>
      </form>
    );
  }

  return (
    <div className="grid gap-4">
      {/* Supabase returns the QR code as an SVG data URI (allowed by img-src data:). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={state.data!.qrCode}
        alt={t("qrAlt")}
        width={180}
        height={180}
        className="mx-auto rounded-control border bg-white p-2"
      />
      <div className="grid gap-1 text-sm">
        <span className="text-muted-foreground">{t("manualKey")}</span>
        <code dir="ltr" className="break-all rounded-control bg-muted px-2 py-1 font-mono text-xs" data-testid="totp-secret">
          {state.data!.secret}
        </code>
      </div>
      <CodeForm locale={locale} factorId={state.data!.factorId!} />
    </div>
  );
}
