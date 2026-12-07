// Created with Claude Code (2026-12-07). "What's the least you're sure you'll
// make in a month?" (safe to spend v2.1, phase 3): opened after the reading's
// Looks right, after Budget answers (Profile), or from Home's "No set payday?"
// card, only while money comes in with no schedule.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { LeastIncomeForm } from "@/components/safe-to-spend/least-income-form";
import { plaidConfig } from "@/lib/plaid/config";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { incomeFrom, ROUTES, safeToSpendIncomePath } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "The least you make | CENSE" };

export default async function SafeToSpendIncomePage({ searchParams }: PageProps<"/safe-to-spend/income">) {
  const from = incomeFrom((await searchParams).from);
  const student = await requireStudent(safeToSpendIncomePath(from));
  if (!plaidConfig()) notFound();
  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) throw new Error("Could not read the student's bank link.");
  if (!loaded.value) redirect(ROUTES.safeToSpendConnect);
  // Nothing to ask (a paycheck on a schedule is counted, too little money in,
  // or the answers cannot be saved yet): straight on to where the question leads.
  const irregular = loaded.value.income?.irregular;
  if (!irregular) redirect(from === "account" ? ROUTES.settings : from === "reading" ? ROUTES.startGoal : ROUTES.home);
  return (
    <LeastIncomeForm
      averageCents={irregular.averageMonthlyCents}
      lowestCents={irregular.lowestMonthlyCents}
      suggestedCents={irregular.suggestedMonthlyCents}
      months={irregular.months}
      savedCents={loaded.value.income?.leastMonthlyCents ?? null}
      from={from}
    />
  );
}
