"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Field, Input, Label } from "@/components/ui/primitives";
import { signInAction } from "@/modules/authentication/actions";

export function SignInForm({ locale, next }: { locale: string; next?: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState(signInAction, {});
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={action} className="grid gap-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {state.error ? <Alert tone="danger">{t(state.error)}</Alert> : null}

      <Field label={t("email")} htmlFor="email">
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          dir="ltr"
          className="h-10"
        />
      </Field>

      <div className="grid gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="password">{t("password")}</Label>
          <Link
            href={`/${locale}/reset-password`}
            className="-my-3 inline-block py-3 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("forgotPassword")}
          </Link>
        </div>
        <div className="relative">
          <Input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            dir="ltr"
            className="h-10 pe-10"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide" : "Reveal"}
            title={showPassword ? t("hidePassword") : t("showPassword")}
            className="absolute inset-y-0 end-0 inline-flex w-10 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {showPassword ? <EyeOffIcon className="size-4" aria-hidden /> : <EyeIcon className="size-4" aria-hidden />}
          </button>
        </div>
      </div>

      <Button
        type="submit"
        variant="brand"
        disabled={pending}
        aria-busy={pending}
        className="mt-1 h-10 w-full font-semibold"
      >
        {pending ? t("signingIn") : t("signIn")}
      </Button>
    </form>
  );
}
