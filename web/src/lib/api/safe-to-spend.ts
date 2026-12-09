import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

import { budgetSchema } from "./budget";

import {
  BILLS,
  computeSafeToSpend,
  COVERED_BY,
  MAX_MONTHLY_CENTS,
  SEMESTER_BILL,
  SPREAD_DAYS,
  type AccountKind,
  type Bill,
  type CoveredBy,
} from "@/lib/safe-to-spend/compute";
import { PAYCHECK_ANSWERS } from "@/lib/safe-to-spend/income-questions";
import { planSafeToSpend, type FoundBill, type IncomeStream, type LongBill, type Payment, type SafeToSpendPlan, type TypedAmounts } from "@/lib/safe-to-spend/plan";

extendZodWithOpenApi(z);

// Safe to spend on a linked bank, sandbox or the production pilot (US-12). The bank is linked and read
// on the server; the browser never receives the access token or any Plaid
// response, only these shapes.

export const billSchema = z.enum(BILLS);
export const coveredBySchema = z.enum(COVERED_BY);
const monthlyCentsSchema = z.int().min(0).max(MAX_MONTHLY_CENTS);

export const billAnswerSchema = z
  .strictObject({
    bill: billSchema,
    coveredBy: coveredBySchema,
    // The student's own monthly amount: the bill for "me", their share for
    // "split", null for "family" and "none". Tuition is asked per semester
    // and sent as its monthly figure.
    monthlyCents: monthlyCentsSchema.nullable(),
    // The day of the month it is due (1 to 31), for a bill the student pays;
    // null for tuition, continuous groceries/car spending and bills they do not pay.
    dueDay: z.int().min(1).max(31).nullable().openapi({ description: "Monthly payment day; null for tuition, continuous groceries/car spending, or bills the student does not pay." }),
  })
  .refine((answer) => (answer.coveredBy === "me" || answer.coveredBy === "split") === (answer.monthlyCents !== null), {
    message: "An amount is needed for me and split, and only for those.",
    path: ["monthlyCents"],
  })
  .refine(
    (answer) =>
      answer.coveredBy !== "me" && answer.coveredBy !== "split" || answer.bill === SEMESTER_BILL
        ? answer.dueDay === null
        : answer.bill === "groceries" || answer.bill === "car" || answer.dueDay !== null,
    { message: "Rent and phone need a due day; groceries and car may be spread through the month.", path: ["dueDay"] },
  );

export const saveSafeToSpendAnswersSchema = z
  .strictObject({
    // One answer for each of the five bills.
    bills: z.array(billAnswerSchema).length(BILLS.length),
    setAsideCents: monthlyCentsSchema,
  })
  .refine((body) => new Set(body.bills.map((answer) => answer.bill)).size === BILLS.length, {
    message: "Answer each bill once.",
    path: ["bills"],
  });

export const createBankLinkSchema = z.strictObject({
  // The one-time token Plaid Link hands the browser; exchanged on the server.
  publicToken: z.string().min(1).max(300),
  // Plaid's id for the bank the student picked in Link (its onSuccess
  // metadata), so a bank already linked is refused before the exchange,
  // which would cost a pilot slot. Checked again with Plaid's own answer.
  institutionId: z.string().min(1).max(100).nullable().optional(),
});

// Which bank a route acts on: one of the student's own (bankId from
// GET /safe-to-spend's banks), or, when left out, every bank (refresh) or a
// new one (link token).
export const bankChoiceSchema = z.strictObject({
  bankId: z.uuid().optional(),
});

// "Count this account in safe to spend" (Settings, Safe to spend).
export const accountCountedSchema = z.strictObject({
  // Plaid's account id, from GET /safe-to-spend's accounts.
  accountId: z.string().min(1).max(200),
  counted: z.boolean(),
});

export const linkTokenSchema = z
  .strictObject({
    linkToken: z.string(),
    studentId: z.uuid(),
    expiration: z.iso.datetime({ offset: true }),
    // create: a new bank. update: the same bank, signing in again.
    mode: z.enum(["create", "update"]),
  })
  .openapi("LinkToken");

// reconnect_needed: sign in to the bank again (Link update mode).
// relink_needed: the Item is gone at Plaid; disconnect and link again.
export const bankLinkStatusSchema = z.enum(["active", "reconnect_needed", "relink_needed"]);

export const bankAccountSchema = z
  .strictObject({
    // The bank it is at (banks[].id).
    bankId: z.uuid(),
    // Plaid's account id; null until the account is read again after Dec 4.
    accountId: z.string().nullable(),
    name: z.string(),
    mask: z.string().nullable(),
    // cash: checking and other everyday accounts. card: its balance owed is
    // subtracted. other: savings and similar.
    kind: z.enum(["cash", "card", "other"]),
    // Plaid's subtype ("checking", "savings", "money market" ...), null on a row read before Dec 4.
    subtype: z.string().nullable(),
    balanceCents: z.int(),
    // Counted in safe to spend: the student's choice, or by default checking,
    // money market, cash management and prepaid yes, savings no. Null for a
    // card, which is always subtracted.
    counted: z.boolean().nullable(),
  })
  .openapi("BankAccount");

// One linked bank (one Plaid Item: one sign-in at one bank).
export const bankSchema = z
  .strictObject({
    id: z.uuid(),
    institutionName: z.string(),
    status: bankLinkStatusSchema,
    linkedAt: z.iso.datetime({ offset: true }),
    refreshedAt: z.iso.datetime({ offset: true }).nullable(),
    bankUpdateAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .openapi("Bank");

const isoDate = z.iso.date();

// Safe to spend v2 (lib/safe-to-spend/plan.ts), present only when the server
// runs with SAFE_TO_SPEND_MODEL=v2 and the student has answered. Every number
// "How it adds up" shows under v2 is one of these fields.
export const safeToSpendPlanSchema = z
  .strictObject({
    model: z.literal("v2"),
    today: isoDate,
    dailyCents: z.int().min(0),
    // pace: the income side is the number (this month's spending money left,
    // spread over the days left; the pace when spending was not read).
    // safety: the look-ahead lowered it to keep a bill or the cards covered.
    // no_income: no paycheck was found.
    limitedBy: z.enum(["pace", "safety", "no_income"]),
    incomeFound: z.boolean(),
    // found; not_found (read, none on a schedule); read_failed (the
    // transactions could not be read); reading (the bank has not sent enough
    // yet). The last two show the cautious no-income number as income unknown.
    incomeStatus: z.enum(["found", "not_found", "read_failed", "reading"]),
    // Each income stream on a detected schedule, family money included.
    streams: z.array(
      z.strictObject({
        name: z.string(),
        familySupport: z.boolean(),
        cadence: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]),
        amountCents: z.int(),
        // The fewest paychecks any month has: weekly 4, every two weeks and twice a month 2, monthly 1.
        paychecksPerMonth: z.int(),
        monthlyCents: z.int(),
        nextPayday: isoDate,
      }),
    ),
    // "The least you're sure you'll make in a month" (Dec 7) when it is the
    // income counted: no paycheck on a schedule was found. Null otherwise.
    leastMonthlyCents: z.int().min(0).nullable(),
    // Typed on This month and counted (Dec 8): the income a month, null when
    // not typed; and how much the typed need lines move the bills a month
    // (positive: more than found), with their line names, null when none.
    typedIncomeMonthlyCents: z.int().min(0).nullable(),
    typedNeeds: z.strictObject({ lines: z.array(z.string()), adjustCents: z.int() }).nullable(),
    incomeMonthlyCents: z.int(),
    billsMonthlyCents: z.int(),
    // Monthly payments found in the bank that no answer covers (rent sent by
    // Zelle, a subscription, a loan), each with its next date.
    foundBills: z.array(z.strictObject({ name: z.string(), amountCents: z.int(), nextDate: isoDate })),
    foundBillsMonthlyCents: z.int(),
    // Bills every 3, 6 or 12 months found in 2 years of transactions (Dec 7):
    // each with its share of a month (in the pace) and what the look-ahead
    // sets aside for it today, and their total a month.
    longBills: z.array(
      z.strictObject({
        name: z.string(),
        cadence: z.enum(["quarterly", "semiannual", "annual"]),
        amountCents: z.int(),
        nextDue: isoDate,
        monthlyCents: z.int(),
        dailyCents: z.int(),
      }),
    ),
    longBillsMonthlyCents: z.int(),
    savingsMonthlyCents: z.int(),
    // Income − bills − found bills − bills every few months − savings a
    // month; below 0 is short. With no income found, income is $0.
    leftMonthlyCents: z.int(),
    daysPerMonth: z.number(),
    paceDailyCents: z.int().nullable(),
    cashCents: z.int(),
    cardCents: z.int(),
    // The look-ahead: today to windowEnd, both included.
    windowEnd: isoDate,
    windowDays: z.int(),
    heldInWindowCents: z.int(),
    windowLeftCents: z.int(),
    safetyDailyCents: z.int(),
    protecting: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("bill"), bill: billSchema, amountCents: z.int(), date: isoDate }),
        z.strictObject({ kind: z.literal("found"), name: z.string(), amountCents: z.int(), date: isoDate }),
        // Cash that must last until money comes in on `date`.
        z.strictObject({ kind: z.literal("payday"), date: isoDate }),
        z.strictObject({ kind: z.literal("cards"), amountCents: z.int() }),
        z.strictObject({ kind: z.literal("overdrawn"), amountCents: z.int() }),
        z.strictObject({ kind: z.literal("savings"), amountCents: z.int() }),
        z.strictObject({ kind: z.literal("undated"), bill: billSchema, amountCents: z.int() }),
        // Income with no schedule: only money already in counts (Dec 7).
        z.strictObject({ kind: z.literal("on_hand") }),
      ])
      .nullable(),
    // The look-ahead's working at its tightest day, when it is the number:
    // cash − cards + payInCents − billsCents − setAsideCents = leftCents, over `days`.
    lookAhead: z
      .strictObject({
        through: isoDate,
        days: z.int(),
        payInCents: z.int(),
        billsCents: z.int(),
        setAsideCents: z.int(),
        leftCents: z.int(),
      })
      .nullable(),
    // Counted cash the number never uses; null unless the pace is the number.
    beyondCushionCents: z.int().nullable(),
    spentThisMonthCents: z.int().nullable(),
    // This month's side of the number (Ben, Dec 7: money not spent rolls over
    // to the days left in the month): monthSpendingCents − spentCents −
    // keptCents − cushionCents = leftCents; dailyCents is leftCents ÷ daysLeft, rounded down,
    // never below 0. rolledCents is what the days before today add (money not
    // spent) or take (spent over the pace). Null with no income or no spending read.
    // paceDailyCents is this month's pace, set from the income found as of
    // the 1st (paceSetOn, Dec 7), or today's pace when none was found then
    // (paceSetOn null): monthSpendingCents is it × daysInMonth. Pay counted
    // since the 1st raises it from the day it was counted (paceFrom, Dec 8):
    // monthSpendingCents is then each day's pace added up.
    rollover: z
      .strictObject({
        paceDailyCents: z.int().min(0),
        paceSetOn: isoDate.nullable(),
        paceFrom: isoDate.nullable(),
        daysInMonth: z.int(),
        daysLeft: z.int(),
        monthSpendingCents: z.int(),
        spentCents: z.int(),
        keptCents: z.int(),
        cushionCents: z.int(),
        leftCents: z.int(),
        dailyCents: z.int().min(0),
        rolledCents: z.int(),
      })
      .nullable(),
    // The bill cushion being built (Ben, Dec 7): the cash short of carrying
    // the student through the look-ahead at the pace, set aside dailyCents a
    // day until readyBy, the day it fills at that rate (null past a year). Null when none is needed.
    cushion: z
      .strictObject({
        neededCents: z.int(),
        dailyCents: z.int(),
        readyBy: isoDate.nullable(),
      })
      .nullable(),
  })
  .openapi("SafeToSpendPlan");

// The schema and the planner's own type must stay the same shape.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const planShapeMatches: Same<z.infer<typeof safeToSpendPlanSchema>, SafeToSpendPlan> = true;
void planShapeMatches;

const payCadenceSchema = z.enum(["weekly", "biweekly", "semimonthly", "monthly"]);
const payrollCueSchema = z.enum(["bank_line", "category", "both"]);

// Safe to spend v2.1, phase 3 (Dec 7): income that is honest about
// uncertainty (lib/safe-to-spend/income-questions.ts).
export const incomeQuestionsSchema = z
  .strictObject({
    // Money in with no schedule (gig payouts, tips, family money now and
    // then): the average and the lowest of the last full months (up to 3),
    // present only when no paycheck on a schedule is counted.
    // suggestedMonthlyCents (Dec 8): what the answer starts at, the lowest
    // month, or the lowest month above $0 when at least 2 had money in; null
    // starts it empty.
    irregular: z
      .strictObject({ averageMonthlyCents: z.int().min(0), lowestMonthlyCents: z.int().min(0), months: z.int().min(1).max(3), suggestedMonthlyCents: z.int().min(0).nullable() })
      .nullable(),
    // The student's saved answer to "What's the least you're sure you'll make
    // in a month?"; null when not answered.
    leastMonthlyCents: z.int().min(0).nullable(),
    // The one question about a payer to ask now: "Is this your paycheck?"
    // (confirm, after 2 deposits with a payroll cue) or "New job? How often
    // are you paid?" (frequency, after 1). key is the detector's hash of the
    // payer; cue says which payroll cue the bank showed. Null: none.
    paycheckQuestion: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("confirm"), key: z.string(), name: z.string(), amountCents: z.int(), cadence: payCadenceSchema, cue: payrollCueSchema }),
        z.strictObject({ kind: z.literal("frequency"), key: z.string(), name: z.string(), amountCents: z.int(), date: isoDate, cue: payrollCueSchema }),
      ])
      .nullable(),
  })
  .openapi("IncomeQuestions");

// "The least you're sure you'll make in a month", never above the student's
// 3-month average (checked on the server).
export const saveLeastIncomeSchema = z.strictObject({ leastMonthlyCents: monthlyCentsSchema });

// An answer about one payer: yes or no to "Is this your paycheck?", or how
// often a new job pays.
export const payerKeySchema = z.string().regex(/^[0-9a-f]{64}$/);
export const savePaycheckAnswerSchema = z.strictObject({
  key: payerKeySchema,
  answer: z.enum(PAYCHECK_ANSWERS),
});

// The payers the student answered about (Profile, "Paychecks you answered",
// Dec 8), each named from today's reading (null when the bank no longer shows
// the payer); names are never stored.
export const answeredPaychecksSchema = z
  .strictObject({
    paychecks: z.array(z.strictObject({ key: payerKeySchema, name: z.string().nullable(), answer: z.enum(PAYCHECK_ANSWERS) })),
  })
  .openapi("AnsweredPaychecks");

export const safeToSpendSchema = z
  .strictObject({
    // The first bank linked. Each bank's own is in banks.
    institutionName: z.string(),
    // The worst of the banks': relink_needed, then reconnect_needed, then active.
    status: bankLinkStatusSchema,
    // When the student's first bank was linked (a new first link starts again).
    linkedAt: z.iso.datetime({ offset: true }),
    // The oldest of the banks' last reads from Plaid; null when one was never read.
    refreshedAt: z.iso.datetime({ offset: true }).nullable(),
    // False until the student has said who covers their bills.
    answered: z.boolean(),
    // The newest Plaid notice not yet read, on any bank.
    bankUpdateAt: z.iso.datetime({ offset: true }).nullable().optional(),
    // Every linked bank, oldest first.
    banks: z.array(bankSchema).min(1),
    // Every account at every bank, bank by bank.
    accounts: z.array(bankAccountSchema),
    bills: z.array(billAnswerSchema),
    setAsideCents: z.int(),
    cashCents: z.int(),
    cardCents: z.int(),
    billsCents: z.int(),
    leftCents: z.int(),
    days: z.literal(SPREAD_DAYS),
    // The number shown: v2's (plan.dailyCents) when plan is present.
    dailyCents: z.int(),
    plan: safeToSpendPlanSchema.optional(),
    // Income questions (Dec 7), with v2 once the answers can be saved
    // (20261207130000_income_answers.sql applied); left out before.
    income: incomeQuestionsSchema.optional(),
  })
  .openapi("SafeToSpend");

export type SafeToSpend = z.infer<typeof safeToSpendSchema>;

// What Cense learned from the bank right after linking (Ben, Nov 21): each
// finding is one line of the "Reading your bank" screen. Names, amounts and
// dates only; never a transaction id, account id or the bank's raw line.
export const bankFindingSchema = z
  .strictObject({
    key: z.string(),
    kind: z.enum(["income", "family", ...BILLS]),
    title: z.string(),
    detail: z.string(),
    // False for a bill the bank never shows: answered "none", nothing asked.
    found: z.boolean(),
  })
  .openapi("BankFinding");

export const bankFindingsSchema = z
  .strictObject({
    findings: z.array(bankFindingSchema),
    // True when this call filled in the setup answers; false when the student
    // had already answered, so nothing they chose was replaced.
    answeredFromBank: z.boolean(),
    // False when the bank has sent less than three weeks of history: nothing
    // was answered from it, and findings is empty for a student who has not
    // answered yet (they get the questions instead).
    enoughHistory: z.boolean(),
    safeToSpend: safeToSpendSchema,
    // Last month from the bank, for "Looks right?" (step 3): the This month
    // budget. Null when it could not be read or the bank's history does not
    // reach back to the start of that month; the findings still show.
    lastMonth: z.union([budgetSchema, z.null()]),
  })
  .openapi("BankFindings");

export type BankFindings = z.infer<typeof bankFindingsSchema>;

export type BillAnswerBody = z.infer<typeof billAnswerSchema>;

// Since 20261204150000_multi_bank.sql: bank_links is the student's (set-aside,
// answered, first linked), bank_items one row per bank, and bank_accounts the
// balances with whether each counts.
export const BANK_LINK_FIELDS = "linked_at, set_aside_cents, answered_at";
export const BANK_ITEM_FIELDS = "id, institution_name, status, linked_at, refreshed_at, bank_update_at";
export const BANK_ACCOUNT_FIELDS = "bank_id, position, account_id, name, mask, kind, subtype, balance_cents, counted";
export const BILL_COVERAGE_FIELDS = "bill, covered_by, monthly_cents, due_day";

export type BankLinkRow = {
  linked_at: string;
  set_aside_cents: number | string;
  answered_at: string | null;
};
export type BankItemRow = {
  id: string;
  institution_name: string;
  status: string;
  linked_at: string;
  refreshed_at: string | null;
  bank_update_at: string | null;
};
export type BankAccountRow = {
  bank_id: string;
  position: number;
  account_id: string | null;
  name: string;
  mask: string | null;
  kind: string;
  subtype: string | null;
  balance_cents: number | string;
  counted: boolean | null;
};
export type BillCoverageRow = { bill: string; covered_by: string; monthly_cents: number | string | null; due_day: number | null };

const iso = (value: string) => new Date(value).toISOString();

// Today (YYYY-MM-DD) on the app's calendar (Eastern, the reminder job's
// default; per-student time zones are SCOPE-20).
export function todayDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const STATUS_ORDER = ["active", "reconnect_needed", "relink_needed"] as const;

// Rows to the API shape, with the sum worked out. bigint columns may arrive
// as strings, so every amount goes through Number(). `banks` must not be
// empty: with no bank there is nothing to show (loadSafeToSpend answers null).
export function safeToSpendFromRows(
  link: BankLinkRow,
  bankRows: BankItemRow[],
  accountRows: BankAccountRow[],
  coverage: BillCoverageRow[],
  today: string = todayDate(),
  // Safe to spend v2's extra inputs, read only when it is on and the student
  // has answered (loadSafeToSpend). Left out: today's model.
  v2?: {
    income: IncomeStream[];
    foundBills?: FoundBill[];
    payments?: Payment[];
    incomeRead: "ok" | "failed" | "too_new";
    spentThisMonthCents: number | null;
    monthIncome?: IncomeStream[];
    longBills?: LongBill[];
    leastMonthlyCents?: number | null;
    typed?: TypedAmounts;
  },
): SafeToSpend {
  const banks = [...bankRows]
    .sort((a, b) => Date.parse(a.linked_at) - Date.parse(b.linked_at) || a.id.localeCompare(b.id))
    .map((row) => ({
      id: row.id,
      institutionName: row.institution_name,
      status: bankLinkStatusSchema.parse(row.status),
      linkedAt: row.linked_at,
      refreshedAt: row.refreshed_at ? iso(row.refreshed_at) : null,
      bankUpdateAt: row.bank_update_at,
    }));
  const order = new Map(banks.map((bank, index) => [bank.id, index]));
  const accounts = accountRows
    .filter((row) => order.has(row.bank_id))
    .sort((a, b) => order.get(a.bank_id)! - order.get(b.bank_id)! || a.position - b.position)
    .map((row) => ({
      bankId: row.bank_id,
      accountId: row.account_id,
      name: row.name,
      mask: row.mask,
      kind: row.kind as AccountKind,
      subtype: row.subtype,
      balanceCents: Number(row.balance_cents),
      counted: row.kind === "card" ? null : row.counted,
    }));
  const bills = BILLS.flatMap((bill) => {
    const row = coverage.find((answer) => answer.bill === bill);
    return row
      ? [{ bill: bill as Bill, coveredBy: row.covered_by as CoveredBy, monthlyCents: row.monthly_cents === null ? null : Number(row.monthly_cents), dueDay: row.due_day }]
      : [];
  });
  const setAsideCents = Number(link.set_aside_cents);
  const read = banks.map((bank) => bank.refreshedAt);
  const notices = banks.map((bank) => bank.bankUpdateAt).filter((at): at is string => at !== null);
  const sum = computeSafeToSpend({ accounts, bills, setAsideCents, today });
  const plan = v2 ? planSafeToSpend({ today, accounts, bills, savingsMonthlyCents: setAsideCents, ...v2 }) : undefined;
  return {
    institutionName: banks[0].institutionName,
    status: banks.reduce((worst, bank) => (STATUS_ORDER.indexOf(bank.status) > STATUS_ORDER.indexOf(worst) ? bank.status : worst), banks[0].status),
    // This is also the generation checked by atomic initialization. Keep
    // PostgreSQL's microseconds; Date.toISOString() truncates them.
    linkedAt: link.linked_at,
    refreshedAt: read.includes(null) ? null : read.reduce((oldest, at) => (Date.parse(at!) < Date.parse(oldest!) ? at : oldest)),
    answered: link.answered_at !== null,
    bankUpdateAt: notices.length === 0 ? null : notices.reduce((newest, at) => (Date.parse(at) > Date.parse(newest) ? at : newest)),
    banks,
    accounts,
    bills,
    ...sum,
    ...(plan ? { dailyCents: plan.dailyCents, plan } : {}),
  };
}
