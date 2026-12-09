"use client";

// Created with Claude Code (2026-12-07). Safe to spend v2.1, phase 3, Ben's
// method for income with no set payday: the student sees their monthly
// average and lowest month (the last full months, up to 3) and answers "What's
// the least you're sure you'll make in a month?", prefilled with the lowest
// month. "If you make more, it's extra." They may lower it freely; above the
// average the helper says so and nothing is saved (the server checks it too).
// A month with no money in is never prefilled as $0 (audit, Dec 8): the
// field starts at the lowest month above $0 when at least 2 months had money
// in, or empty.
// The screen is the setup questions' own: one question, a field, one button.
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { AppHeader } from "@/components/ui/app-header";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { TextField } from "@/components/ui/text-field";
import { ReadRow } from "@/components/your-money/parts";
import { SENSITIVE, track } from "@/lib/analytics";
import { typedAmount } from "@/lib/amount-field";
import { parseAmount, saveLeastIncome } from "@/lib/api-client/safe-to-spend";
import { centsToInput, dollarsToCents, moneyAmount } from "@/lib/money";
import { ROUTES, safeToSpendIncomePath, signInPath, type IncomeFrom } from "@/lib/routes";
import { aboveAverageLine, INCOME_COPY, irregularMonthsLine } from "@/lib/safe-to-spend/copy";
import { useIsMounted } from "@/lib/use-is-mounted";

const AMOUNT_ERROR = "Enter an amount, like 650.";

const wholeDollars = (cents: number) => Math.floor(cents / 100) * 100;

// Where Back goes, and where Save goes, by where the question opened.
const BACK: Record<IncomeFrom, { href: string; label: string }> = {
  reading: { href: ROUTES.home, label: "Home" },
  account: { href: ROUTES.settings, label: "Your account" },
  home: { href: ROUTES.home, label: "Home" },
};
const AFTER: Record<IncomeFrom, string> = { reading: ROUTES.startGoal, account: ROUTES.settings, home: ROUTES.home };
const SOURCE = { reading: "reading", account: "budget_answers", home: "home" } as const;

export function LeastIncomeForm({
  averageCents,
  lowestCents,
  suggestedCents,
  months,
  savedCents,
  from,
}: {
  averageCents: number;
  lowestCents: number;
  // What the field starts at with no saved answer (irregular.suggestedMonthlyCents); null: empty.
  suggestedCents: number | null;
  months: number;
  // The saved answer, or null: then the field starts at suggestedCents.
  savedCents: number | null;
  from: IncomeFrom;
}) {
  const router = useRouter();
  const isMounted = useIsMounted();
  // A suggestion starts in whole dollars, rounded down: cents would claim a
  // precision "the least you're sure of" does not have (design review, Dec 8).
  const start = savedCents ?? (suggestedCents === null ? null : wholeDollars(suggestedCents));
  const [value, setValue] = useState(start === null ? "" : centsToInput(start));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const typed = parseAmount(value);
  // The helper shows as soon as the amount goes past the average, however
  // far past: an amount over parseAmount's $100,000 is still an amount, and
  // the average is what it is over (Dec 8: 6,121,200 said "Enter an amount").
  const written = dollarsToCents(value, { minCents: 0, maxCents: Number.MAX_SAFE_INTEGER });
  const above = written !== null && written > averageCents;
  const fieldError = above ? aboveAverageLine(averageCents) : error === AMOUNT_ERROR ? error : undefined;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending || above) return;
    if (typed === null) {
      setError(AMOUNT_ERROR);
      return;
    }
    setPending(true);
    setError(null);
    const outcome = await saveLeastIncome(typed);
    if (!isMounted()) return;
    if (outcome.kind === "ok") {
      track("least_income_saved", { source: SOURCE[from], amount: typed === lowestCents || typed === wholeDollars(lowestCents) ? "lowest_month" : typed < lowestCents ? "below_lowest" : "above_lowest" });
      // Replace, so Back does not reopen the question.
      router.replace(AFTER[from]);
      router.refresh();
      return;
    }
    setPending(false);
    if (outcome.kind === "signed-out") {
      router.replace(signInPath(safeToSpendIncomePath(from)));
      return;
    }
    setError(outcome.message);
  }

  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={BACK[from].href} backLabel={BACK[from].label} />
        <main className="flex flex-1 flex-col">
          <form method="post" noValidate onSubmit={save} className="flex flex-1 flex-col gap-4 px-6 pt-4 pb-6">
            <h1 className="font-heading text-h3 font-medium text-navy">{INCOME_COPY.leastTitle}</h1>
            {/* The student's own money in: masked in session replay. */}
            <ul aria-label={irregularMonthsLine(months)} className={SENSITIVE}>
              <ReadRow label={INCOME_COPY.average} sub={irregularMonthsLine(months)} value={moneyAmount(averageCents)} />
              <ReadRow label={INCOME_COPY.lowest} value={moneyAmount(lowestCents)} />
            </ul>
            <TextField
              label={INCOME_COPY.leastLabel}
              hint={INCOME_COPY.leastExtra}
              inputMode="decimal"
              autoComplete="off"
              placeholder="$0"
              value={value}
              onChange={(event) => {
                setError(null);
                setValue(typedAmount(event));
              }}
              error={fieldError}
              disabled={pending}
              className={SENSITIVE}
            />
            <div className="flex-1" />
            {error && error !== AMOUNT_ERROR ? <ErrorMessage>{error}</ErrorMessage> : null}
            <Button type="submit" pending={pending} disabled={above}>
              Save
            </Button>
          </form>
        </main>
      </div>
    </div>
  );
}
