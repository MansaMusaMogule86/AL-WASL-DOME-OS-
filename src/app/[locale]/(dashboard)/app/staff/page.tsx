import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { EmptyState } from "@/components/shared/states";
import { DateCell } from "@/components/ui/data-table";
import { Alert, Badge, PageHeader, Panel, TBody, TD, TH, THead, TR, Table } from "@/components/ui/primitives";
import { isLocale } from "@/i18n/config";
import { authorize, can } from "@/lib/auth/actor";
import { formatDateTime } from "@/lib/dates";
import { assignableRoles, listPendingInvitations, listStaff } from "@/modules/staff/server/queries";
import { InviteDialog, MemberActions, RevokeInvitationButton } from "./staff-client";

export async function generateMetadata() {
  return { title: (await getTranslations("staff"))("title") };
}

export default async function StaffPage() {
  const raw = await rootLocale();
  const locale = isLocale(raw) ? raw : "en";
  const actor = await authorize(locale, "staff.read");
  const canManage = can(actor, "staff.manage");
  const t = await getTranslations("staff");
  const [members, invitations, roles] = await Promise.all([
    listStaff(actor),
    canManage ? listPendingInvitations(actor) : Promise.resolve([]),
    canManage ? assignableRoles(actor) : Promise.resolve([]),
  ]);
  const roleOptions = roles.map((r) => ({ key: r.key, label: locale === "ar" ? r.nameAr : r.nameEn }));
  const orgName = locale === "ar" ? actor.organization.displayNameAr : actor.organization.displayNameEn;

  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle", { organization: orgName })}
        actions={canManage ? <InviteDialog locale={locale} roles={roleOptions} /> : undefined}
      />
      {!canManage ? <Alert>{t("noPermission")}</Alert> : null}

      <Panel aria-labelledby="members-heading" data-tour="staff-directory">
        <h2 id="members-heading" className="border-b px-4 py-3 font-medium">
          {t("members")}
        </h2>
        {members.length === 0 ? (
          <div className="p-4">
            <EmptyState title={t("empty")} />
          </div>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t("name")}</TH>
                <TH>{t("email")}</TH>
                <TH>{t("role")}</TH>
                <TH>{t("status")}</TH>
                <TH>{t("joined")}</TH>
                {canManage ? <TH className="text-end">{(await getTranslations("common"))("actions")}</TH> : null}
              </TR>
            </THead>
            <TBody>
              {members.map((m) => {
                const self = m.userId === actor.userId;
                const name = m.fullName || m.email;
                return (
                  <TR key={m.memberId}>
                    <TD className="whitespace-nowrap font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span>{name}</span>
                        {self ? <Badge>{t("you")}</Badge> : null}
                      </span>
                    </TD>
                    <TD dir="ltr" className="whitespace-nowrap text-start text-muted-foreground">
                      {m.email}
                    </TD>
                    <TD className="whitespace-nowrap">{locale === "ar" ? m.roleNameAr : m.roleNameEn}</TD>
                    <TD className="whitespace-nowrap">
                      <Badge dot tone={m.status === "active" ? "success" : "warning"}>{t(`statusLabel.${m.status}`)}</Badge>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <DateCell value={m.joinedAt} locale={locale} />
                    </TD>
                    {canManage ? (
                      <TD className="text-end">
                        {self ? null : (
                          <MemberActions
                            locale={locale}
                            memberId={m.memberId}
                            name={name}
                            roleKey={m.roleKey}
                            status={m.status}
                            roles={roleOptions}
                          />
                        )}
                      </TD>
                    ) : null}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Panel>

      {canManage ? (
        <Panel aria-labelledby="invitations-heading">
          <h2 id="invitations-heading" className="border-b px-4 py-3 font-medium">
            {t("invitations")}
          </h2>
          {invitations.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">{t("pendingEmpty")}</p>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>{t("email")}</TH>
                  <TH>{t("role")}</TH>
                  <TH>{t("expires")}</TH>
                  <TH className="text-end">{(await getTranslations("common"))("actions")}</TH>
                </TR>
              </THead>
              <TBody>
                {invitations.map((inv) => (
                  <TR key={inv.id}>
                    <TD dir="ltr" className="text-start">
                      {inv.email}
                    </TD>
                    <TD>{locale === "ar" ? inv.roleNameAr : inv.roleNameEn}</TD>
                    <TD className="tabular text-muted-foreground">{formatDateTime(inv.expiresAt, locale)}</TD>
                    <TD className="text-end">
                      <RevokeInvitationButton locale={locale} invitationId={inv.id} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Panel>
      ) : null}
    </div>
  );
}
