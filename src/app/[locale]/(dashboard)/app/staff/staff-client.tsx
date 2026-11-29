"use client";

import { useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert, Field, Input, Select } from "@/components/ui/primitives";
import type { StaffActionState } from "@/modules/staff/schemas";
import {
  changeRoleAction,
  inviteStaffAction,
  revokeInvitationAction,
  setMemberStatusAction,
} from "@/modules/staff/server/actions";

type RoleOption = { key: string; label: string };

function useErrorMessage(state: StaffActionState) {
  const t = useTranslations("staff");
  return state.error ? t(`errors.${state.error}`) : null;
}

export function InviteDialog({ locale, roles, triggerLabel }: { locale: string; roles: RoleOption[]; triggerLabel?: string }) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(inviteStaffAction, {});
  const error = useErrorMessage(state);
  const [copied, setCopied] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setCopied(false);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="brand">{triggerLabel ?? t("invite")}</Button>
      </DialogTrigger>
      <DialogContent title={triggerLabel ?? t("invite")} closeLabel={tc("close")}>
        {state.ok && state.inviteUrl ? (
          <div className="grid gap-3">
            <Alert tone="success">{t("inviteCreated")}</Alert>
            <p className="text-sm text-muted-foreground">{t("inviteLinkHint")}</p>
            <div className="flex gap-2">
              <Input readOnly value={state.inviteUrl} dir="ltr" aria-label={t("inviteCreated")} data-testid="invite-url" />
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(state.inviteUrl!);
                  setCopied(true);
                }}
              >
                {copied ? tc("copied") : tc("copy")}
              </Button>
            </div>
          </div>
        ) : (
          <form action={action} className="grid gap-4" noValidate>
            <input type="hidden" name="locale" value={locale} />
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Field label={t("inviteeEmail")} htmlFor="invite-email">
              <Input id="invite-email" name="email" type="email" required dir="ltr" />
            </Field>
            <Field label={t("role")} htmlFor="invite-role">
              <Select id="invite-role" name="roleKey" defaultValue="receptionist">
                {roles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" disabled={pending}>
              {t("inviteSubmit")}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Role change and suspend/reactivate, each requiring a reason (audited). */
export function MemberActions({
  locale,
  memberId,
  name,
  roleKey,
  status,
  roles,
}: {
  locale: string;
  memberId: string;
  name: string;
  roleKey: string;
  status: "active" | "suspended" | "removed";
  roles: RoleOption[];
}) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const [mode, setMode] = useState<null | "role" | "status">(null);
  // Close + toast inside the action callback (an event), not in an effect.
  const [roleState, roleAction, rolePending] = useActionState(async (prev: StaffActionState, fd: FormData) => {
    const result = await changeRoleAction(prev, fd);
    if (result.ok) {
      toast.success(t("roleChanged"));
      setMode(null);
    }
    return result;
  }, {});
  const [statusState, statusAction, statusPending] = useActionState(async (prev: StaffActionState, fd: FormData) => {
    const result = await setMemberStatusAction(prev, fd);
    if (result.ok) {
      toast.success(t("statusChanged"));
      setMode(null);
    }
    return result;
  }, {});
  const roleError = useErrorMessage(roleState);
  const statusError = useErrorMessage(statusState);
  const nextStatus = status === "active" ? "suspended" : "active";


  const reasonField = (state: StaffActionState) => (
    <Field
      label={t("reason")}
      htmlFor={`reason-${memberId}`}
      error={state.fieldErrors?.reason ? t("reasonRequired") : undefined}
    >
      <Input id={`reason-${memberId}`} name="reason" required minLength={3} maxLength={500} />
    </Field>
  );

  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" variant="ghost" onClick={() => setMode("role")} aria-label={t("roleFor", { name })}>
        {t("changeRole")}
      </Button>
      <Button
        size="sm"
        variant={status === "active" ? "ghost" : "outline"}
        onClick={() => setMode("status")}
        aria-label={t("statusFor", { name })}
      >
        {status === "active" ? t("suspend") : t("reactivate")}
      </Button>

      <Dialog open={mode === "role"} onOpenChange={(o) => setMode(o ? "role" : null)}>
        <DialogContent title={t("confirmRoleTitle", { name })} closeLabel={tc("close")}>
          <form action={roleAction} className="grid gap-4">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="memberId" value={memberId} />
            {roleError ? <Alert tone="danger">{roleError}</Alert> : null}
            <Field label={t("role")} htmlFor={`role-${memberId}`}>
              <Select id={`role-${memberId}`} name="roleKey" defaultValue={roleKey}>
                {roles.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
            {reasonField(roleState)}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMode(null)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={rolePending}>
                {tc("confirm")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={mode === "status"} onOpenChange={(o) => setMode(o ? "status" : null)}>
        <DialogContent
          title={nextStatus === "suspended" ? t("confirmSuspendTitle", { name }) : t("confirmReactivateTitle", { name })}
          description={nextStatus === "suspended" ? t("confirmSuspendBody") : undefined}
          closeLabel={tc("close")}
        >
          <form action={statusAction} className="grid gap-4">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="memberId" value={memberId} />
            <input type="hidden" name="status" value={nextStatus} />
            {statusError ? <Alert tone="danger">{statusError}</Alert> : null}
            {reasonField(statusState)}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setMode(null)}>
                {tc("cancel")}
              </Button>
              <Button type="submit" variant={nextStatus === "suspended" ? "danger" : "primary"} disabled={statusPending}>
                {nextStatus === "suspended" ? t("suspend") : t("reactivate")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RevokeInvitationButton({ locale, invitationId }: { locale: string; invitationId: string }) {
  const t = useTranslations("staff");
  const [, action, pending] = useActionState(async (prev: StaffActionState, fd: FormData) => {
    const result = await revokeInvitationAction(prev, fd);
    if (result.ok) toast.success(t("revoked"));
    else if (result.error) toast.error(t(`errors.${result.error}`));
    return result;
  }, {});
  return (
    <form action={action}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="invitationId" value={invitationId} />
      <Button size="sm" variant="ghost" type="submit" disabled={pending}>
        {t("revoke")}
      </Button>
    </form>
  );
}
