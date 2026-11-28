"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { requestPasswordResetAction, updatePasswordAction } from "@/modules/authentication/actions";

export function ResetRequestForm({ locale }: { locale: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState(requestPasswordResetAction, {});
  if (state.ok) return <Alert tone="success">{t("resetSent")}</Alert>;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.error ? <Alert tone="danger">{t(state.error)}</Alert> : null}
      <Field label={t("email")} htmlFor="email" error={state.fieldErrors?.email ? t("invalidCredentials") : undefined}>
        <Input id="email" name="email" type="email" autoComplete="username" required dir="ltr" />
      </Field>
      <Button type="submit" disabled={pending}>
        {t("sendResetLink")}
      </Button>
    </form>
  );
}

export function UpdatePasswordForm({ locale }: { locale: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState(updatePasswordAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.error ? <Alert tone="danger">{t(state.error)}</Alert> : null}
      <Field
        label={t("newPassword")}
        htmlFor="password"
        hint={t("passwordRules")}
        error={fe.password ? t("weakPassword") : undefined}
      >
        <Input id="password" name="password" type="password" autoComplete="new-password" required dir="ltr" />
      </Field>
      <Field
        label={t("confirmPassword")}
        htmlFor="confirm"
        error={fe.confirm ? t("passwordsDontMatch") : undefined}
      >
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required dir="ltr" />
      </Field>
      <Button type="submit" disabled={pending}>
        {t("updatePassword")}
      </Button>
    </form>
  );
}
