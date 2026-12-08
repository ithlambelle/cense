// Created with Claude Code (2026-12-08). Profile, "Paychecks you answered":
// what the student said about each payer ("Is this your paycheck?", "How
// often are you paid?"), with Undo, so a No is never forever (audit, Dec 8).
// Read on the server; payer names come from today's reading, never stored.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { AnsweredPaychecks } from "@/components/safe-to-spend/answered-paychecks";
import { plaidConfig } from "@/lib/plaid/config";
import { readSafeToSpend } from "@/lib/plaid/store";
import { ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";

export const metadata: Metadata = { title: "Paychecks you answered | CENSE" };

export default async function AnsweredPaychecksPage() {
  const student = await requireStudent(ROUTES.answeredPaychecks);
  if (!plaidConfig()) notFound();
  const read = await readSafeToSpend(student);
  if (!read.ok) throw new Error("Could not read the student's bank link.");
  if (!read.value.safeToSpend) redirect(ROUTES.safeToSpendConnect);
  return <AnsweredPaychecks paychecks={read.value.answered.map(({ key, name, answer }) => ({ key, name, answer }))} />;
}
