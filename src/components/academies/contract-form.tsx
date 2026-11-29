import { useTranslations } from "next-intl";
import { Field, Input, Select } from "@/components/ui/primitives";
import { BILLING_BASES } from "@/modules/academies/operations";
import { saveContractAction } from "@/modules/academies/server/operations-actions";

const textarea =
  "min-h-20 w-full rounded-control border border-input bg-background px-3 py-2 text-base sm:text-sm placeholder:text-muted-foreground";
/** 1250 fils → "12.50" (string arithmetic; money is never a float). */
const major = (minor: string | null) => (minor == null ? "" : `${BigInt(minor) / 100n}.${String(BigInt(minor) % 100n).padStart(2, "0")}`);

/** Create a contract, or edit a DRAFT one (RLS refuses edits after submission). Rates are optional terms, never assumed. */
export function ContractForm({
  locale,
  academies,
  contract,
}: {
  locale: string;
  academies: { id: string; nameEn: string }[];
  contract?: {
    id: string;
    academyId: string;
    title: string;
    startsOn: string;
    endsOn: string;
    billingBasis: string;
    rateMinor: string | null;
    depositMinor: string | null;
    holidayDates: string[];
    termsNotes: string | null;
  };
}) {
  const t = useTranslations("academyOps");
  return (
    <form action={saveContractAction} className="grid gap-4" data-testid="contract-form">
      <input type="hidden" name="locale" value={locale} />
      {contract ? <input type="hidden" name="id" value={contract.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("fields.academy")} htmlFor="k-academy">
          {contract ? (
            <>
              <input type="hidden" name="academyId" value={contract.academyId} />
              <Input id="k-academy" value={academies.find((a) => a.id === contract.academyId)?.nameEn ?? ""} disabled />
            </>
          ) : (
            <Select id="k-academy" name="academyId" required defaultValue="">
              <option value="" disabled>{t("fields.chooseAcademy")}</option>
              {academies.map((a) => <option key={a.id} value={a.id}>{a.nameEn}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t("fields.title")} htmlFor="k-title">
          <Input id="k-title" name="title" required minLength={2} maxLength={160} defaultValue={contract?.title ?? ""} placeholder={t("contracts.titlePlaceholder")} />
        </Field>
        <Field label={t("fields.startsOn")} htmlFor="k-start">
          <Input id="k-start" name="startsOn" type="date" required dir="ltr" defaultValue={contract?.startsOn} />
        </Field>
        <Field label={t("fields.endsOn")} htmlFor="k-end">
          <Input id="k-end" name="endsOn" type="date" required dir="ltr" defaultValue={contract?.endsOn} />
        </Field>
        <Field label={t("fields.billingBasis")} htmlFor="k-basis">
          <Select id="k-basis" name="billingBasis" defaultValue={contract?.billingBasis ?? "per_session"}>
            {BILLING_BASES.map((b) => <option key={b} value={b}>{t(`billing.${b}`)}</option>)}
          </Select>
        </Field>
        <Field label={t("fields.rateAed")} htmlFor="k-rate" hint={t("contracts.rateHint")}>
          <Input id="k-rate" name="rate" inputMode="decimal" dir="ltr" pattern="^\d{1,9}(\.\d{1,2})?$" defaultValue={major(contract?.rateMinor ?? null)} placeholder="—" />
        </Field>
        <Field label={t("fields.depositAed")} htmlFor="k-deposit">
          <Input id="k-deposit" name="deposit" inputMode="decimal" dir="ltr" pattern="^\d{1,9}(\.\d{1,2})?$" defaultValue={major(contract?.depositMinor ?? null)} placeholder="—" />
        </Field>
        <Field label={t("fields.holidays")} htmlFor="k-holidays" hint={t("contracts.holidaysHint")}>
          <Input id="k-holidays" name="holidayDates" dir="ltr" defaultValue={contract?.holidayDates.join(", ") ?? ""} placeholder="2026-12-02, 2026-12-03" />
        </Field>
      </div>
      <Field label={t("fields.termsNotes")} htmlFor="k-notes">
        <textarea id="k-notes" name="termsNotes" maxLength={4000} className={textarea} defaultValue={contract?.termsNotes ?? ""} />
      </Field>
      <div>
        <button type="submit" className="h-10 rounded-control bg-brand px-5 text-sm font-semibold text-brand-foreground hover:bg-brand-hover">
          {contract ? t("contracts.saveDraft") : t("contracts.create")}
        </button>
      </div>
    </form>
  );
}
