import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

// Created with Claude Code (2026-12-23). The payments behind "Spent so far"
// and what the student says does not count (US-14). A payment is named by a
// key only the server can make, never a transaction or account id.
export const spendingKeySchema = z.string().regex(/^[0-9a-f]{64}$/);

const itemSchema = z.strictObject({
  key: spendingKeySchema,
  postedOn: z.iso.date(),
  name: z.string(),
  // The whole payment; a refund is below zero.
  amountCents: z.int(),
  // How much of it the student said does not count.
  leftOutCents: z.int().min(0),
  // How much of it a refund in the list already gave back.
  refundedCents: z.int().min(0),
  // The student left some of it out, so it can be undone.
  corrected: z.boolean(),
});

export const spendingSchema = z
  .strictObject({
    month: z.iso.date(),
    // The month's spending: for this month, "Spent so far".
    totalCents: z.int().min(0),
    // Safe to spend a day now; null for a month gone by, or when it is not worked out.
    dailyCents: z.int().min(0).nullable(),
    // Counted refunds for purchases outside this month's, which never take a
    // category below $0: the counted rows add up to totalCents less this.
    refundsOverCents: z.int().min(0),
    // This month's spending money less what was spent, before anything kept for
    // bills; below zero when more was spent, so a correction shows even while the day's
    // number is still $0. Null for a month gone by, or when not worked out.
    leftCents: z.int().nullable(),
    // False when corrections cannot be saved yet.
    available: z.boolean(),
    // Payments for bills safe to spend already keeps money for are not listed.
    hasBills: z.boolean(),
    counted: z.array(itemSchema),
    // Left out in full, or in part with the rest a bill.
    notCounted: z.array(itemSchema),
    // Deposits that could have paid something back, none used already.
    moneyIn: z.array(z.strictObject({ key: spendingKeySchema, postedOn: z.iso.date(), name: z.string(), amountCents: z.int().min(1), likely: z.boolean() })),
  })
  .openapi("Spending");

// Part or all of the payment, or the deposits that paid it back.
export const saveCorrectionSchema = z.union([
  z.strictObject({ leftOutCents: z.int().min(1).max(1_000_000_000) }),
  z.strictObject({ paidBackBy: z.array(spendingKeySchema).min(1).max(10) }),
]);
