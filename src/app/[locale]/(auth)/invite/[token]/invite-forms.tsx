"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input } from "@/components/ui/primitives";
import { acceptInviteAction, inviteSignUpAction } from "@/modules/authentication/actions";

export function AcceptInviteForm({ locale, token }: { locale: string; token: string }) {
  const t = useTranslations("invite");
  const ta = useTranslations("auth");
  const [state, action, pending] = useActionState(acceptInviteAction, {});
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="token" value={token} />
      {state.error ? (
        <Alert tone="danger">{state.error === "rateLimited" ? ta("rateLimited") : t(state.error)}</Alert>
      ) : null}
      <Button type="submit" variant="brand" disabled={pending}>
        {t("accept")}
      </Button>
    </form>
  );
}

export function InviteSignUpForm({ locale, token }: { locale: string; token: string }) {
  const t = useTranslations("invite");
  const ta = useTranslations("auth");
  const [state, action, pending] = useActionState(inviteSignUpAction, {});
  const fe = state.fieldErrors ?? {};
  if (state.ok && state.data?.confirmEmail) return <Alert tone="success">{t("confirmEmail")}</Alert>;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="token" value={token} />
      {state.error ? <Alert tone="danger">{ta(state.error)}</Alert> : null}
      <Field label={t("fullName")} htmlFor="fullName" error={fe.fullName ? ta("genericError") : undefined}>
        <Input id="fullName" name="fullName" autoComplete="name" required />
      </Field>
      <Field label={ta("email")} htmlFor="email" error={fe.email ? ta("invalidCredentials") : undefined}>
        <Input id="email" name="email" type="email" autoComplete="username" required dir="ltr" />
      </Field>
      <Field
        label={ta("password")}
        htmlFor="password"
        hint={ta("passwordRules")}
        error={fe.password ? ta("weakPassword") : undefined}
      >
        <Input id="password" name="password" type="password" autoComplete="new-password" required dir="ltr" />
      </Field>
      <Button type="submit" disabled={pending}>
        {t("createAccount")}
      </Button>
    </form>
  );
}
