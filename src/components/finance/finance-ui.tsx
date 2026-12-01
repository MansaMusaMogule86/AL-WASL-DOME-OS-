import type { ReactNode } from "react";
import { financeAction } from "@/modules/finance/server/actions";

export function FinanceForm({ op, back, locale, children, className, label }: {
  op: string; back: string; locale: "en" | "ar"; children: ReactNode; className?: string; label?: string;
}) {
  return (
    <form action={financeAction} className={className} aria-label={label}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="op" value={op} />
      {children}
    </form>
  );
}

export const METHODS = ["cash", "card_terminal", "bank_transfer", "cheque", "other"] as const;
export const methodTone = { cash: "success", card_terminal: "info", bank_transfer: "neutral", cheque: "neutral", other: "neutral" } as const;
