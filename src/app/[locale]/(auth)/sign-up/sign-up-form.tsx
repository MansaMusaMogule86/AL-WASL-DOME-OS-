"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { customerSignUpAction } from "@/modules/portal/server/actions";

export function SignUpForm({ locale }: { locale: string }) {
  const t = useTranslations("portal");
  const [state, action, pending] = useActionState(customerSignUpAction, {});
  if (state.ok) return <Alert tone="success" role="status">{t("checkEmail")}</Alert>;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {state.error ? <Alert tone="danger" role="alert">{t(`signUpErrors.${state.error}`)}</Alert> : null}
      <Field label={t("fullName")} htmlFor="fullName"><Input id="fullName" name="fullName" required minLength={2} maxLength={120} autoComplete="name" dir="auto" className="h-10" /></Field>
      <Field label={t("email")} htmlFor="email"><Input id="email" name="email" type="email" required autoComplete="email" dir="ltr" className="h-10" /></Field>
      <Field label={t("password")} htmlFor="password" hint={t("passwordHint")}><Input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" dir="ltr" className="h-10" /></Field>
      <Button type="submit" variant="brand" disabled={pending} aria-busy={pending} className="h-10 w-full font-semibold" data-testid="portal-signup">
        {pending ? t("creating") : t("createAccount")}
      </Button>
    </form>
  );
}
