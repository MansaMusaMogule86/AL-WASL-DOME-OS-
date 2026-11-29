"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Alert, Field, Input, Select } from "@/components/ui/primitives";
import {
  ACADEMY_CATEGORIES, CONTACT_ROLES, PIPELINE_STAGES, RELATIONSHIP_STATUSES, SOURCE_OUTCOMES, SOURCE_TYPES,
  VERIFICATION_STATUSES,
} from "@/modules/academies/constants";
import type { AcademyRow } from "@/modules/academies/server/queries";
import {
  addContactAction, addSourceAction, saveAcademyAction, type AcademyActionState,
} from "@/modules/academies/server/actions";

const textareaClass =
  "min-h-20 w-full rounded-control border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-ring";

function useFieldError(state: AcademyActionState) {
  const t = useTranslations("academies.errors");
  return (name: string) => (state.fieldErrors?.[name] ? t(state.fieldErrors[name]!) : undefined);
}

function FormError({ state }: { state: AcademyActionState }) {
  const t = useTranslations("academies.errors");
  return state.error ? <Alert tone="danger">{t(state.error)}</Alert> : null;
}

export function AcademyForm({ locale, academy, cancelHref }: { locale: string; academy?: AcademyRow; cancelHref: string }) {
  const t = useTranslations("academies");
  const [state, action, pending] = useActionState(saveAcademyAction, {});
  const err = useFieldError(state);
  const select = (name: string, options: readonly string[], ns: string, value?: string) => (
    <Field label={t(`fields.${name}`)} htmlFor={`f-${name}`} error={err(name)}>
      <Select id={`f-${name}`} name={name} defaultValue={value}>
        {options.map((o) => (
          <option key={o} value={o}>
            {t(`${ns}.${o}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
  const input = (name: string, value?: string | number | null, props: Record<string, unknown> = {}, labelKey = name) => (
    <Field label={t(`fields.${labelKey}`)} htmlFor={`f-${name}`} error={err(name)}>
      <Input id={`f-${name}`} name={name} defaultValue={value ?? ""} aria-invalid={!!err(name)} {...props} />
    </Field>
  );

  return (
    <form action={action} className="grid gap-6" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {academy ? <input type="hidden" name="id" value={academy.id} /> : null}
      <FormError state={state} />

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-medium">{t("profile.business")}</legend>
        {input("nameEn", academy?.nameEn, { required: true })}
        {input("nameAr", academy?.nameAr, { dir: "rtl" })}
        {input("legalName", academy?.legalName)}
        {select("category", ACADEMY_CATEGORIES, "category", academy?.category)}
        {input("website", academy?.website, { dir: "ltr", type: "url", placeholder: "https://" })}
        {input("email", academy?.email, { dir: "ltr", type: "email" })}
        {input("phone", academy?.phone, { dir: "ltr", type: "tel", placeholder: "+971 50 123 4567" })}
        {input("locationNote", academy?.locationNote)}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 font-medium">{t("profile.commercial")}</legend>
        {select("relationshipStatus", RELATIONSHIP_STATUSES, "relationship", academy?.relationshipStatus)}
        {select("verificationStatus", VERIFICATION_STATUSES, "verification", academy?.verificationStatus)}
        {select("pipelineStage", PIPELINE_STAGES, "pipeline", academy?.pipelineStage)}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-1 font-medium">{t("profile.advertised")}</legend>
        <p className="text-sm text-muted-foreground sm:col-span-2">{t("advertisedNotice")}</p>
        <Field label={t("fields.programs")} htmlFor="f-programs" hint={t("fields.programsHint")} error={err("programs")}>
          <textarea id="f-programs" name="programs" defaultValue={academy?.programs.join("\n") ?? ""} className={textareaClass} />
        </Field>
        <div className="grid content-start gap-4">
          {input("advertisedHours", academy?.advertisedHours, {}, "hours")}
          <div className="grid grid-cols-2 gap-4">
            {input("advertisedAgeMin", academy?.advertisedAgeMin, { type: "number", min: 2, max: 99 }, "ageMin")}
            {input("advertisedAgeMax", academy?.advertisedAgeMax, { type: "number", min: 2, max: 99 }, "ageMax")}
          </div>
        </div>
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="text-sm font-medium">{t("fields.weekdays")}</legend>
          <div className="flex flex-wrap gap-3">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <label key={d} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="advertisedWeekdays" value={d} defaultChecked={academy?.advertisedWeekdays.includes(d)} />
                {t(`weekday.${d}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <legend className="mb-2 font-medium">{t("fields.notes")}</legend>
        {input("color", academy?.color ?? "#101010", { type: "color", className: "h-10 w-24 p-1" }, "color")}
        <Field label={t("fields.notes")} htmlFor="f-notes" error={err("notes")}>
          <textarea id="f-notes" name="notes" defaultValue={academy?.notes ?? ""} className={textareaClass} />
        </Field>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="brand" disabled={pending}>
          {t("actions.save")}
        </Button>
        <Button asChild variant="outline">
          <Link href={cancelHref}>{t("actions.cancel")}</Link>
        </Button>
      </div>
    </form>
  );
}

function ActionDialog({
  trigger, title, action, children,
}: {
  trigger: string;
  title: string;
  action: (prev: AcademyActionState, form: FormData) => Promise<AcademyActionState>;
  children: (err: (name: string) => string | undefined) => ReactNode;
}) {
  const tc = useTranslations("common");
  const t = useTranslations("academies");
  const [open, setOpen] = useState(false);
  // Close the dialog from the action itself once the save succeeded (no effect needed).
  const [state, formAction, pending] = useActionState(async (prev: AcademyActionState, form: FormData) => {
    const result = await action(prev, form);
    if (result.ok) setOpen(false);
    return result;
  }, {});
  const err = useFieldError(state);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">{trigger}</Button>
      </DialogTrigger>
      <DialogContent title={title} closeLabel={tc("close")}>
        <form action={formAction} className="grid gap-4" noValidate>
          <FormError state={state} />
          {children(err)}
          <Button type="submit" variant="brand" disabled={pending}>
            {t("actions.save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AddContactDialog({ locale, academyId }: { locale: string; academyId: string }) {
  const t = useTranslations("academies");
  return (
    <ActionDialog trigger={t("actions.addContact")} title={t("actions.addContact")} action={addContactAction}>
      {(err) => (
        <>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="academyId" value={academyId} />
          <Field label={t("fields.fullName")} htmlFor="c-name" error={err("fullName")}>
            <Input id="c-name" name="fullName" required />
          </Field>
          <Field label={t("fields.role")} htmlFor="c-role">
            <Select id="c-role" name="role" defaultValue="manager">
              {CONTACT_ROLES.map((r) => <option key={r} value={r}>{t(`contactRole.${r}`)}</option>)}
            </Select>
          </Field>
          <Field label={t("fields.phone")} htmlFor="c-phone" error={err("phone")}>
            <Input id="c-phone" name="phone" type="tel" dir="ltr" placeholder="+971 50 123 4567" />
          </Field>
          <Field label={t("fields.email")} htmlFor="c-email" error={err("email")}>
            <Input id="c-email" name="email" type="email" dir="ltr" />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isPrimary" /> {t("fields.isPrimary")}
          </label>
        </>
      )}
    </ActionDialog>
  );
}

export function AddSourceDialog({ locale, academyId }: { locale: string; academyId: string }) {
  const t = useTranslations("academies");
  return (
    <ActionDialog trigger={t("actions.addSource")} title={t("actions.addSource")} action={addSourceAction}>
      {(err) => (
        <>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="academyId" value={academyId} />
          <Field label={t("fields.sourceType")} htmlFor="s-type">
            <Select id="s-type" name="sourceType" defaultValue="official_website">
              {SOURCE_TYPES.map((s) => <option key={s} value={s}>{t(`sourceType.${s}`)}</option>)}
            </Select>
          </Field>
          <Field label={t("fields.url")} htmlFor="s-url" error={err("url")}>
            <Input id="s-url" name="url" type="url" dir="ltr" placeholder="https://" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("fields.checkedOn")} htmlFor="s-date" error={err("checkedOn")}>
              <Input id="s-date" name="checkedOn" type="date" />
            </Field>
            <Field label={t("fields.outcome")} htmlFor="s-outcome">
              <Select id="s-outcome" name="outcome" defaultValue="confirmed">
                {SOURCE_OUTCOMES.map((o) => <option key={o} value={o}>{t(`outcome.${o}`)}</option>)}
              </Select>
            </Field>
          </div>
          <Field label={t("fields.summary")} htmlFor="s-summary" error={err("summary")}>
            <textarea id="s-summary" name="summary" required className={textareaClass} />
          </Field>
        </>
      )}
    </ActionDialog>
  );
}

/** Native confirm before archiving; restore needs no confirmation. */
export function ConfirmSubmit({ label, confirm, variant = "outline" }: { label: string; confirm?: string; variant?: "outline" | "brand" }) {
  return (
    <Button
      type="submit"
      variant={variant}
      size="sm"
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {label}
    </Button>
  );
}
