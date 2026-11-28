import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getVerifiedClaims } from "@/lib/auth/actor";
import { inviteTokenField } from "@/modules/authentication/schemas";
import { AcceptInviteForm, InviteSignUpForm } from "./invite-forms";

export async function generateMetadata() {
  const t = await getTranslations("invite");
  return { title: t("accept") };
}

/**
 * Invitation details are not shown before authentication: the token is only
 * redeemable by the invited email address, and revealing the organization or
 * role to anyone holding a link would leak information.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const locale = (await rootLocale()) as "en" | "ar";
  const parsed = inviteTokenField.safeParse((await params).token);
  if (!parsed.success) notFound();
  const token = parsed.data;
  const claims = await getVerifiedClaims();
  const t = await getTranslations("invite");

  return (
    <div className="grid gap-5">
      <h1 className="text-xl font-semibold">{t("accept")}</h1>
      {claims ? (
        <>
          <p className="text-sm text-muted-foreground">{t("signedInAs", { email: claims.email ?? "" })}</p>
          <AcceptInviteForm locale={locale} token={token} />
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("signInFirst")}</p>
          <InviteSignUpForm locale={locale} token={token} />
          <Link
            href={`/${locale}/sign-in?next=${encodeURIComponent(`/${locale}/invite/${token}`)}`}
            className="text-sm underline-offset-4 hover:underline"
          >
            {(await getTranslations("auth"))("signIn")}
          </Link>
        </>
      )}
    </div>
  );
}
