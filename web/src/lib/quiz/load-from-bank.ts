// Created with Claude Code (2026-12-08). Reads what the student's linked bank
// tells the card quiz (lib/quiz/from-bank.ts), on the server, with the
// student's own session. Read only: nothing is written, and no Plaid call is
// made (the stored accounts and transactions only).
import "server-only";

import type { Student } from "@/lib/api/auth";
import { todayDate } from "@/lib/api/safe-to-spend";
import { plaidConfig } from "@/lib/plaid/config";
import { readIncomeAnswers } from "@/lib/plaid/income-answers";
import { recentTransactions } from "@/lib/plaid/pages";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { answeredIncome, countedAccountIds, incomeFromTransactions } from "@/lib/safe-to-spend/plan-inputs";

import { annualIncomeCents, type FromBank } from "./from-bank";

// As far back as safe to spend reads pay (plaid/store.ts, V2_READ_DAYS): three
// sightings of a monthly paycheck.
const READ_DAYS = 124;

// Null with no bank linked, with safe to spend off (as Home), or when a read
// fails: the quiz then asks as before. Never throws, so the quiz always opens.
export async function loadFromBank(student: Student): Promise<FromBank | null> {
  if (!plaidConfig()) return null;
  try {
    const linked = await loadSafeToSpend(student);
    if (!linked.ok || !linked.value) return null;
    const bank = linked.value;
    const hasCard = bank.accounts.some((account) => account.kind === "card");
    // Safe to spend v2 has already read the pay: the same streams Home counts.
    if (bank.plan) return { hasCard, annualIncomeCents: annualIncomeCents(bank.plan.streams) };
    return { hasCard, annualIncomeCents: await payFromTransactions(student, countedAccountIds(bank.accounts)) };
  } catch {
    console.warn(JSON.stringify({ event: "quiz_from_bank_read_failed" }));
    return null;
  }
}

// The pay safe to spend v2 would find, by the same rules: only into counted
// accounts, a payer the student said No to left out, one they said Yes to in.
async function payFromTransactions(student: Student, counted: ReadonlySet<string> | null): Promise<number | null> {
  const today = todayDate();
  const [rows, answers] = await Promise.all([recentTransactions(student, READ_DAYS), readIncomeAnswers(student)]);
  if (!rows.ok) return null;
  const read = incomeFromTransactions(rows.value, today, counted);
  if (read.incomeRead !== "ok") return null;
  const { income } = answeredIncome(rows.value, today, read, answers.ok ? answers.value : null, counted);
  return annualIncomeCents(income.filter((stream) => !stream.unconfirmed));
}
