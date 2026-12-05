import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

import { MAX_AMOUNT_CENTS } from "@/lib/budget/amount";
import { CATEGORY_KEYS } from "@/lib/budget/categories";
import { BILLS } from "@/lib/safe-to-spend/compute";

extendZodWithOpenApi(z);

// Your money, This month (US-12): the budget from the student's own stored
// transactions and the numbers they typed. Totals only: never a transaction,
// a merchant or an account.

// The lines a student can type a number for. Saving is the safe-to-spend
// set-aside, saved through PUT /safe-to-spend/answers.
export const budgetLineKeySchema = z.enum(["income", ...CATEGORY_KEYS] as [string, ...string[]]);

export const budgetLineSchema = z
  .strictObject({
    key: z.string(),
    label: z.string(),
    group: z.enum(["income", "need", "want", "saving"]),
    amountCents: z.int(),
    // The bank's number for the line; null when the bank has none.
    bankCents: z.int().nullable(),
    // True when the student typed the number; for saving, when the savings
    // goal is above $0.
    typed: z.boolean(),
    // Bills from the student's safe-to-spend answers that the bank did not
    // show that month: the part added to amountCents, the part the bank
    // already showed somewhere, and the money sent to people still unmatched
    // when the bill was checked. Empty for most lines.
    answers: z.array(z.strictObject({ bill: z.enum(BILLS), amountCents: z.int(), seenCents: z.int(), sentCents: z.int() })),
    // fixed or changing, once the recurring detector says; null until then.
    recurrence: z.enum(["recurring", "variable"]).nullable(),
  })
  .openapi("BudgetLine");

export const budgetSchema = z
  .strictObject({
    // The month the bank numbers are from (the last full calendar month).
    month: z.iso.date(),
    // False until any transaction has arrived from the bank.
    hasBankData: z.boolean(),
    income: budgetLineSchema,
    needs: z.array(budgetLineSchema),
    wants: z.array(budgetLineSchema),
    saving: budgetLineSchema,
    // Left over each month; below zero when short.
    remainingCents: z.int(),
    shortfallCents: z.int(),
    // True only when needs and fixed wants alone are more than income.
    fixedOverIncome: z.boolean(),
  })
  .openapi("Budget");

export const saveBudgetLineSchema = z.strictObject({
  amountCents: z.int().min(0).max(MAX_AMOUNT_CENTS),
});

export type Budget = z.infer<typeof budgetSchema>;

// The student's own posted transactions behind one line of This month, for
// that month (US-14): shown only when the student taps the line (D44). Date,
// a name (the merchant, else the bank's own line, else the line's label) and
// the amount each adds to the line; never a transaction or account id.
export const lineTransactionsSchema = z
  .strictObject({
    line: budgetLineKeySchema,
    // The month, YYYY-MM-01: the budget's month.
    month: z.iso.date(),
    // The sum of the amounts: the line's bank number for the month.
    totalCents: z.int(),
    transactions: z.array(
      z.strictObject({
        postedOn: z.iso.date(),
        name: z.string(),
        // Money in for income, money out for a spending line; a refund is below zero.
        amountCents: z.int(),
      }),
    ),
  })
  .openapi("LineTransactions");

export type LineTransactions = z.infer<typeof lineTransactionsSchema>;

// A month as the path names it: its first day.
export const budgetMonthSchema = z.iso.date().refine((value) => value.endsWith("-01"), { message: "Use the month's first day." });
