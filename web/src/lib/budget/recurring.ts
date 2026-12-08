import "server-only";

import { createHmac } from "node:crypto";

import { parseTokenKey } from "@/lib/plaid/token-box";

// The subset of the private US-14 transaction projection used by detection.
export type RecurringTransaction = {
  transaction_id: string;
  account_id: string;
  posted_on: string;
  amount_cents: number;
  pending: boolean;
  category: string | null;
  category_detailed?: string | null;
  merchant_name: string | null;
  description?: string | null;
};

export type RecurringCandidate = {
  key: string;
  name: string;
  kind: "bill" | "income";
  familySupport?: true;
  // The account it lands in or leaves from: safe to spend counts only pay
  // into accounts that count toward it.
  accountId: string;
  // Bills: the median amount matched (a utility that varies: the most in the
  // last three months, variableBill). Income: the typical recent paycheck
  // (payAmounts).
  amountCents: number;
  // Bills: the smallest amount matched (never under 70% of amountCents).
  // Income: what safe to spend counts, a low recent paycheck (payAmounts:
  // the second lowest of the last two months, or the lowest with fewer than
  // four paychecks).
  lowestCents: number;
  // Plaid's detailed category of the latest payment, when it has one: safe
  // to spend v2 leaves out a found bill the student already answered for
  // (rent, phone), by this category.
  categoryDetailed?: string;
  nextDate: string;
  occurrences: number;
  // Income read with lenientIncome only: how many days from its scheduled
  // payday this student's paychecks have been landing (landsDays): −2 is two
  // days early (an early-pay bank). Left out when 0.
  landsDays?: number;
} & (
  | { cadence: "weekly" | "biweekly" }
  // paydayDay: the day of the month it is paid, or "last" when every
  // observation fell on its month's last day.
  | { cadence: "monthly"; paydayDay?: Payday }
  | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] }
);

type Payday = number | "last";
// A candidate before its account is added (one stream's estimate).
type WithoutAccount<T> = T extends unknown ? Omit<T, "accountId"> : never;
type Estimate = WithoutAccount<RecurringCandidate>;

const DAY = 86_400_000;
const GENERIC_APP_OR_TRANSFER = /^(?:venmo|cash ?app|pay ?pal)$|\b(?:venmo|cash ?app|pay ?pal)\b.*\b(?:cash[ -]?out|transfer)\b/i;
const CASH_OUT = /\b(?:cash[ -]?out|instant transfer|standard transfer|transfer to bank|bank transfer|add money|top ?up)\b/i;
const OWN_ACCOUNT = /\b(?:from|to)\s+(?:my\s+)?(?:chk|checking|sav|savings|acct|account|brokerage|x+\d|\*+\d|#\d)/i;
const SENDER = /\bfrom\s+([a-z].*)/i;
const RECIPIENT = /\bto\s+([a-z].*)/i;
// Money in from a bank or other financial institution is the student's own
// money moving from an account Cense cannot see ("ONLINE TRANSFER FROM ALLY
// BANK SAVINGS"), never income. Family money from a person stays income (D34).
// Generic banking words and brands that are never a person's name count
// anywhere in the sender.
const INSTITUTION = new RegExp(
  "\\b(?:bank|banking|savings|credit union|financial|finance|brokerage|invest\\w*|capital one|sofi|wealthfront|betterment|chime|" +
    "fidelity|robinhood|citi|citibank|wells fargo|pnc|us bank|navy federal|usaa|goldman sachs|marcus by goldman|charles schwab|" +
    "jpmorgan|acorns|coinbase|m1 finance)\\b",
  "i",
);
// Brands that are also people's names, first ("FROM MARCUS JOHNSON") or last
// ("FROM DAVID SCHWAB", often the student's own surname), count only when
// nothing but the brand and banking words is left ("FROM CHASE", "FROM ALLY
// SAV 1234", "XFER FROM SCHWAB").
const NAME_LIKE_INSTITUTION = /^(?:ally|chase|marcus|discover|citizens|td|schwab|santander|varo)$/i;
const BANKING_WORDS = /\b(?:sav(?:ings)?|chk|checking|acct|account|ach|online|transfer|xfer|ext|external|trnsfr|dda|via|by|the|of|from|to)\b/gi;

export function namesInstitution(sender: string): boolean {
  if (INSTITUTION.test(sender)) return true;
  const rest = sender.replace(REFERENCE_SUFFIX, "").replace(BANKING_WORDS, " ").replace(/[^a-z]+/gi, " ").trim();
  return NAME_LIKE_INSTITUTION.test(rest);
}

const GENERIC_PAYEE = /^(?:zelle|venmo|cash ?app|pay ?pal|apple cash|transfer|payment)$/i;
const NON_BILL_OUTFLOWS = new Set([
  "TRANSFER_OUT_SAVINGS",
  "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_OUT_WITHDRAWAL",
]);
const REFERENCE_SUFFIX = /\s+(?:(?:conf(?:irmation)?|ref(?:erence)?|trace)(?:\b|#)|(?:ppd\s+)?id\b).*$/i;
// Every loan payment is a bill (a mortgage, a car loan, a personal loan, buy
// now pay later), named by its kind when the bank gives no merchant, except
// a credit card payment: safe to spend already takes card balances off, so
// the payment would count twice (bench of Dec 6: a $1,800 mortgage was never
// found, and the number was $114 a day too high).
const LOAN_NAMES: Record<string, string> = {
  LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT: "Student loan payment",
  LOAN_PAYMENTS_MORTGAGE_PAYMENT: "Mortgage payment",
  LOAN_PAYMENTS_CAR_PAYMENT: "Car payment",
};
const CARD_PAYMENT = "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";
const NON_INCOME_TRANSFERS = new Set([
  "TRANSFER_IN_SAVINGS",
  "TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS",
  "TRANSFER_IN_CASH_ADVANCES_AND_LOANS",
]);
// late: lenientIncome only, how far one paycheck may be off its slot and how
// long the next one may be overdue before the schedule is dropped.
const PATTERNS = [
  { cadence: "weekly", days: 7, tolerance: 1, late: 3 },
  { cadence: "biweekly", days: 14, tolerance: 2, late: 4 },
  { cadence: "monthly", days: null, tolerance: 3, late: 5 },
] as const;
// Amounts may be this far from the median (strict rules only; lenientIncome
// reads the schedule from dates, and payAmounts decides what a paycheck is).
const AMOUNT_SHARE = 0.3;

export type DetectOptions = {
  // Safe to spend v2 builds its number on income, so an ordinary irregularity
  // must not drop a paycheck. When the strict schedule finds no fit, income is
  // tried again from the dates alone (lenientEstimate): one paycheck may be
  // off its slot by up to `late` days (a Friday holiday posted Monday), one
  // paycheck may be skipped between two seen, the next one may be up to
  // `late` days overdue (Friday's pay not in by Sunday), any amount counts,
  // and a deposit that is not a paycheck (a bonus, a reimbursement, a
  // duplicate row) is left out instead of dropping the stream. A payer with
  // two deposits on most paydays is two streams (splitPaydays). Bills, and
  // every other caller (the setup reading), keep the strict rules.
  lenientIncome?: boolean;
};

// Keep this fallback aligned with plaid.is_income in the transaction-description migration.
function transferSender(description: string, merchant: string, detail: string | null | undefined): string | undefined {
  const sender = description.match(SENDER)?.[1].replace(REFERENCE_SUFFIX, "").trim();
  if (sender) return sender;
  if (detail === "TRANSFER_IN_ACCOUNT_TRANSFER") return /\bzelle\b/i.test(merchant) ? merchant : undefined;
  if (detail === "TRANSFER_IN_TRANSFER_IN_FROM_APPS") return;
  if (merchant && !GENERIC_APP_OR_TRANSFER.test(merchant)) return merchant;
}

// Generic deposit words that name no payer.
const GENERIC_LINE_WORDS = /\b(?:direct|dir|dep|deposit|deposits|payroll|pay|ppd|ach|credit|cr|electronic|online|transfer|xfer|from|ref|id|co|entry|descr|des|web|tel|ccd)\b/gi;
// The payer a bank line names, lower case with digits and references dropped:
// "BOSTONUNIVERSITY - Payroll Deposit DEPOSIT 12345" is "bostonuniversity".
// Undefined when only generic deposit words are left.
export function payerFromLine(line: string): string | undefined {
  const rest = line.normalize("NFKC").replace(REFERENCE_SUFFIX, "").replace(GENERIC_LINE_WORDS, " ").replace(/[^a-z]+/gi, " ").trim().toLowerCase();
  return rest.replace(/\s/g, "").length >= 3 ? rest : undefined;
}

// A payer's key (and every candidate's): an HMAC of its identity (the
// account it lands in or leaves from, money in or out, and the payer's name),
// never a plain SHA-256 (audit, Dec 8: the key is stored in paycheck_answers,
// and a plain hash of an account id and a payer's name can be confirmed by
// hashing guesses). The HMAC's secret is derived from PLAID_TOKEN_KEY, the
// server's 32-byte key that seals Plaid tokens (token-box.ts), with a fixed
// label, so there is no new secret to manage and the key never leaves the
// server: HMAC-SHA256(PLAID_TOKEN_KEY, PAYER_KEY_LABEL). Changing
// PLAID_TOKEN_KEY already means every student links again; it also makes
// saved answers unmatched, so they are asked again. Without PLAID_TOKEN_KEY
// (tests, or safe to spend off: plaidConfig needs it) the label alone is the
// secret.
const PAYER_KEY_LABEL = "cense payer key v1";
let payerSecret: { from: string | undefined; secret: Buffer } | null = null;
function payerKeySecret(): Buffer {
  const from = process.env.PLAID_TOKEN_KEY;
  if (payerSecret && payerSecret.from === from) return payerSecret.secret;
  const key = parseTokenKey(from);
  const secret = key ? createHmac("sha256", key).update(PAYER_KEY_LABEL).digest() : Buffer.from(PAYER_KEY_LABEL);
  payerSecret = { from, secret };
  return secret;
}
export function payerKey(identity: string): string {
  return createHmac("sha256", payerKeySecret()).update(identity).digest("hex");
}

function iso(day: number): string {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

function dayOf(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = Date.parse(`${date}T00:00:00Z`) / DAY;
  return Number.isFinite(day) && iso(day) === date ? day : null;
}

function plusMonths(day: number, months: number): number {
  const anchor = new Date(day * DAY);
  anchor.setUTCDate(1);
  anchor.setUTCMonth(anchor.getUTCMonth() + months + 1);
  anchor.setUTCDate(0);
  const original = new Date(day * DAY).getUTCDate();
  anchor.setUTCDate(Math.min(original, anchor.getUTCDate()));
  return anchor.getTime() / DAY;
}

// A payroll cue (Ben, Dec 7: ask "Is this your paycheck?" after 2 paychecks
// only with one): the bank line says payroll or direct deposit, or Plaid
// files it as wages. Plaid's own words for it vary by bank: "PAYROLL",
// "DIR DEP", "DIRECT DEP" (and DIRECT DEPOSIT). INCOME_SALARY is not in
// Plaid's taxonomy today; kept in case.
//
// Narrowed (audit, Dec 8), because a false "Is this your paycheck?" is a
// student being asked about an aid refund: PPD is no cue (it is the ACH code
// for any company's deposit: aid refunds, insurance claims, a parent's bank
// transfer, an Amazon refund all carry it); a line that says refund, claim,
// reimburse, rebate, return, reversal, adjustment, interest or tax is never
// pay, whatever the category; and a deposit under PAYROLL_MIN_CENTS ($50) is
// never asked about.
// Which cue a row has, so analytics can say which one led to a "No" (Ben:
// "if we get a bunch of no answers, we need to edit"); null for none.
const PAYROLL_LINE = /\b(?:payroll|dir\.? ?dep|direct ?dep)/i;
const NOT_PAY_LINE = /\b(?:refunds?|refunded|claims?|reimb\w*|rebates?|returns?|returned|reversal|revers(?:e|ed)|adj(?:ustment)?s?|interest|tax\w*)\b/i;
const PAYROLL_CATEGORIES = new Set(["INCOME_WAGES", "INCOME_SALARY"]);
export const PAYROLL_MIN_CENTS = 5_000;
export type PayrollCue = "bank_line" | "category" | "both";
export function payrollCue(row: Pick<RecurringTransaction, "merchant_name" | "description" | "category_detailed" | "amount_cents">): PayrollCue | null {
  const text = `${row.merchant_name ?? ""} ${row.description ?? ""}`;
  if (!(Math.abs(row.amount_cents) >= PAYROLL_MIN_CENTS) || NOT_PAY_LINE.test(text)) return null;
  const category = PAYROLL_CATEGORIES.has(row.category_detailed ?? "");
  const line = PAYROLL_LINE.test(text);
  return category && line ? "both" : category ? "category" : line ? "bank_line" : null;
}

// A payer named only by the bank line, as a name to show: "campus cafe" is
// "Campus Cafe" (audit, Dec 8: "Is this your paycheck? Deposit, $300" named
// no one).
const lineName = (payer: string) => payer.split(" ").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ").slice(0, 60);

type Observation = { day: number; amount: number; name: string; detail: string | null; cue: PayrollCue | null };
type Group = { kind: RecurringCandidate["kind"]; familySupport: boolean; unnamed: boolean; accountId: string; observations: Observation[] };

// Money in from one payer the detector reads as income (the same rows it
// would find pay in: never the student's own money moving, a cash-out,
// interest it is not handed, or a bank), each deposit with its date and
// whether its bank line has a payroll cue. key is the detector's own key for
// the payer (a stream it later finds from them has the same key), null for
// money in with no name (grouped by amount, never asked about by name).
// For safe to spend v2.1 (Dec 7): monthly totals for irregular income, and
// "Is this your paycheck?" after 2 paychecks.
export type IncomeGroup = {
  key: string | null;
  name: string;
  familySupport: boolean;
  accountId: string;
  deposits: { date: string; amountCents: number; cue: PayrollCue | null }[];
};

export function incomeGroups(rows: readonly RecurringTransaction[], asOf: string): IncomeGroup[] {
  const today = dayOf(asOf);
  if (today === null) throw new RangeError("Expected a valid YYYY-MM-DD date");
  return [...readGroups(rows, today)]
    .filter(([, group]) => group.kind === "income")
    .map(([identity, group]) => ({
      key: group.unnamed ? null : payerKey(identity),
      name: group.observations[group.observations.length - 1].name,
      familySupport: group.familySupport,
      accountId: group.accountId,
      deposits: [...group.observations].sort((a, b) => a.day - b.day).map(({ day, amount, cue }) => ({ date: iso(day), amountCents: amount, cue })),
    }));
}

// Every row read once into its group: the detector's whole reading of who
// paid whom, before any schedule is looked for.
function readGroups(rows: readonly RecurringTransaction[], today: number): Map<string, Group> {
  const groups = new Map<string, Group>();
  const transfers = new Map<number, Map<number, Set<string>>>();
  for (const row of rows) {
    const isTransfer = row.amount_cents > 0 ? row.category === "TRANSFER_OUT" : row.category === "TRANSFER_IN";
    if (row.pending || !isTransfer || !row.account_id || !Number.isSafeInteger(row.amount_cents) || row.amount_cents === 0) continue;
    const day = dayOf(row.posted_on);
    if (day === null || day > today || day < today - 183) continue;
    const days = transfers.get(row.amount_cents) ?? new Map<number, Set<string>>();
    const accounts = days.get(day) ?? new Set<string>();
    accounts.add(row.account_id);
    days.set(day, accounts);
    transfers.set(row.amount_cents, days);
  }

  const seen = new Set<string>();
  for (const row of rows) {
    const day = dayOf(row.posted_on);
    const merchant = row.merchant_name?.trim().replace(/\s+/g, " ") ?? "";
    const detail = row.category_detailed;
    if (row.pending || !row.account_id || !row.transaction_id || day === null || day < today - 180 || day > today ||
      !Number.isSafeInteger(row.amount_cents) || row.amount_cents === 0 || seen.has(row.transaction_id)) continue;

    const kind = row.amount_cents < 0 ? "income" : "bill";
    const amount = Math.abs(row.amount_cents);
    const loan = row.category === "LOAN_PAYMENTS" && detail && detail !== CARD_PAYMENT ? (Object.hasOwn(LOAN_NAMES, detail) ? LOAN_NAMES[detail] : "Loan payment") : undefined;
    const deposit = row.category === "TRANSFER_IN" && detail === "TRANSFER_IN_DEPOSIT";
    const description = row.description?.trim().replace(/\s+/g, " ") ?? "";
    let familySupport = false;
    let transferParty: string | undefined;
    if (row.category === "TRANSFER_IN" || row.category === "TRANSFER_OUT") {
      const matchingDays = transfers.get(-row.amount_cents);
      if (matchingDays && [-3, -2, -1, 0, 1, 2, 3].some((offset) =>
        [...(matchingDays.get(day + offset) ?? [])].some((account) => account !== row.account_id))) continue;
      const transferText = `${merchant} ${description}`;
      if (CASH_OUT.test(transferText) || OWN_ACCOUNT.test(description)) continue;
      if (row.category === "TRANSFER_IN") {
        if (kind !== "income" || NON_INCOME_TRANSFERS.has(detail ?? "")) continue;
        // The student's own money from an unlinked bank, by the sender the
        // bank line names or Plaid's merchant name.
        const named = description.match(SENDER)?.[1].replace(REFERENCE_SUFFIX, "").trim();
        // A deposit's merchant can be the student's own bank (a check at the
        // branch), so only its bank line's sender is read.
        if ((named && namesInstitution(named)) || (!deposit && merchant && namesInstitution(merchant))) continue;
        if (!deposit) {
          transferParty = transferSender(description, merchant, detail);
          if (!transferParty) continue;
          familySupport = true;
        }
      } else {
        if (kind !== "bill" || NON_BILL_OUTFLOWS.has(detail ?? "")) continue;
        // Budget totals include generic app payments. A recurring bill
        // suggestion also needs a recipient to avoid combining unrelated payments.
        transferParty = description.match(RECIPIENT)?.[1].replace(REFERENCE_SUFFIX, "").trim();
        if (!transferParty && detail !== "TRANSFER_OUT_ACCOUNT_TRANSFER" && merchant &&
          !GENERIC_PAYEE.test(merchant) && !GENERIC_APP_OR_TRANSFER.test(merchant)) transferParty = merchant;
        if (!transferParty) continue;
        // Money sent to a bank or other financial institution ("ONLINE TRANSFER
        // TO ALLY SAVINGS") is the student's own money moving to an account
        // Cense cannot see, never a bill: safe to spend would take it on top of
        // the savings goal. The same test the income side uses (audit of #191).
        if (namesInstitution(transferParty)) continue;
      }
    } else if ((kind === "income") !== (row.category === "INCOME") ||
      (row.category === "LOAN_PAYMENTS" && !loan)) {
      continue;
    }
    if (!merchant && !transferParty && kind === "bill" && !loan) continue;
    seen.add(row.transaction_id);
    // Pay with no merchant name is often named only by the bank's line
    // ("BOSTONUNIVERSITY - Payroll Deposit DEPOSIT"). Grouped by amount, a raise
    // split one job into two groups and the old one looked like it had stopped
    // (bench of #191, Dec 7: $0 for a student paid $500 then $800). The line's
    // payer keeps every paycheck in one group, and names it (Dec 8); a generic
    // line ("DIRECT DEPOSIT") still groups by amount, as "Deposit" or "Income".
    const linePayer = kind === "income" && !merchant && !transferParty ? payerFromLine(description) : undefined;
    const transferName = kind === "income" ? "Family support" : "Recurring payment";
    const name = transferParty && transferParty !== merchant ? transferName : merchant ||
      (loan ?? (linePayer ? lineName(linePayer) : deposit ? "Deposit" : "Income"));
    const knownSource = transferParty || merchant || linePayer;
    const source = knownSource ? knownSource.normalize("NFKC").toLowerCase() : detail ?? row.category;
    const unnamed = !knownSource;
    const identity = JSON.stringify([row.account_id, kind, source, ...(unnamed || familySupport ? [unnamed, familySupport] : [])]);
    const group = groups.get(identity) ?? { kind, familySupport, unnamed, accountId: row.account_id, observations: [] };
    group.observations.push({ day, amount, name, detail: detail ?? null, cue: kind === "income" ? payrollCue(row) : null });
    groups.set(identity, group);
  }

  return groups;
}

// Call once per student with posted USD rows. This produces suggestions, not
// confirmed bills. Requiring three observations deliberately leaves annual
// and other poorly evidenced streams unclassified in a 180-day window.
export function detectRecurringTransactions(
  rows: readonly RecurringTransaction[],
  asOf: string,
  options: DetectOptions = {},
): RecurringCandidate[] {
  const today = dayOf(asOf);
  if (today === null) throw new RangeError("Expected a valid YYYY-MM-DD date");
  const groups = readGroups(rows, today);
  const candidates: RecurringCandidate[] = [];
  for (const [identity, { kind, familySupport, unnamed, accountId, observations }] of groups) {
    const bands: Observation[][] = [];
    if (unnamed) {
      for (const observation of observations.sort((a, b) => a.amount - b.amount)) {
        const band = bands[bands.length - 1];
        if (band && observation.amount <= band[0].amount * 1.3) band.push(observation);
        else bands.push([observation]);
      }
    } else {
      bands.push(observations);
    }
    const lenient = options.lenientIncome === true && kind === "income";
    for (const band of bands) {
      const key = unnamed ? JSON.stringify([identity, band[0].amount]) : identity;
      const streams = lenient ? splitPaydays(band) : [band];
      for (const [index, stream] of streams.entries()) {
        const candidate = estimateCandidate(streams.length > 1 ? JSON.stringify([key, index]) : key, kind, familySupport, stream, today, lenient);
        if (!candidate) continue;
        const lands = lenient ? landsDays(candidate, stream) : 0;
        candidates.push({ ...candidate, accountId, ...(lands === 0 ? {} : { landsDays: lands }) });
      }
    }
  }
  return candidates.sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.key.localeCompare(b.key));
}

function payday(month: number, day: Payday): number {
  const last = new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0));
  last.setUTCDate(day === "last" ? last.getUTCDate() : Math.min(day, last.getUTCDate()));
  return last.getTime() / DAY;
}

function monthOf(day: number): number {
  const date = new Date(day * DAY);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

// A payday that falls on a Saturday or Sunday is paid the Friday before.
function paidOn(scheduled: number): number {
  const weekday = new Date(scheduled * DAY).getUTCDay();
  return weekday === 6 ? scheduled - 1 : weekday === 0 ? scheduled - 2 : scheduled;
}

// How many days a deposit is from a calendar payday: 0 on the payday itself,
// and 0 on the Friday before a payday that falls on a weekend (Sunday Nov
// 15's pay posted Friday Nov 13), so a weekend never makes the 14th look
// like the payday. Below 0 is early.
function offsetFrom(posted: number, scheduled: number): number {
  const direct = posted - scheduled;
  const friday = posted - paidOn(scheduled);
  return Math.abs(friday) < Math.abs(direct) ? friday : direct;
}

function semimonthlyFit(days: readonly number[], today: number) {
  if (days.length < 4) return;
  const first = new Date(days[0] * DAY);
  const month = first.getUTCFullYear() * 12 + first.getUTCMonth();
  let best: { paydayDays: readonly [Payday, Payday]; next: number; error: number } | undefined;
  for (let early = 1; early <= 21; early += 1) {
    // Try month end first so a tie keeps the calendar convention.
    const later: Payday[] = ["last", ...Array.from({ length: Math.max(0, 21 - early) }, (_, index) => early + 10 + index)];
    for (const late of later) {
      const minLate = late === "last" ? 28 : Math.min(28, late);
      const shortestGap = Math.min(minLate - early, 28 - minLate + early);
      if (shortestGap < 10) continue;
      const paydayDays = [early, late] as const;
      for (let start = -2; start <= 3; start += 1) {
        const scheduled = (index: number) => {
          const slot = start + index;
          return payday(month + Math.floor(slot / 2), paydayDays[Math.abs(slot % 2)]);
        };
        let error = 0;
        for (const [index, posted] of days.entries()) {
          const offset = offsetFrom(posted, scheduled(index));
          if (offset < -3 || offset > 1) {
            error = Infinity;
            break;
          }
          error += Math.abs(offset);
        }
        const next = scheduled(days.length);
        if (next >= today - 1 && error < (best?.error ?? Infinity)) {
          best = { paydayDays, next: next < today ? scheduled(days.length + 1) : next, error };
        }
      }
    }
  }
  return best;
}

function dayOfMonth(day: number): number {
  return new Date(day * DAY).getUTCDate();
}

function isLastDay(day: number): boolean {
  return new Date((day + 1) * DAY).getUTCDate() === 1;
}

// A monthly payday: "last" when every observation fell on its month's last
// day (the 28th in February, then the 31st), else the anchor's own day. Bills
// only; pay reads its day with monthlyPayday.
function paydayDayOf(days: readonly number[], anchor: number): Payday {
  return days.every(isLastDay) ? "last" : dayOfMonth(anchor);
}

// The day of the month a monthly paycheck is due, from every deposit seen,
// never the first alone: Friday Jul 31 is the Saturday Aug 1 payday paid
// early, so a payer on the 1st first seen on Jul 31 is on the 1st, not the
// 31st (audit of #191). The day that the most deposits fall on, counting a
// Friday paid for a weekend payday as that payday; a tie goes to the later
// day, so the month's money is never expected sooner than it comes.
function monthlyPayday(days: readonly number[]): Payday {
  let best: Payday = "last";
  let most = -1;
  for (const candidate of ["last", ...Array.from({ length: 31 }, (_, index) => 31 - index)] as Payday[]) {
    const hits = days.filter((day) => [monthOf(day), monthOf(day) + 1].some((month) => offsetFrom(day, payday(month, candidate)) === 0)).length;
    if (hits > most) [best, most] = [candidate, hits];
  }
  return best;
}

// The scheduled monthly payday after the one `last` paid, on `paydayDay`.
function nextMonthlyPayday(last: number, paydayDay: Payday): number {
  const month = [monthOf(last) - 1, monthOf(last), monthOf(last) + 1]
    .reduce((a, b) => (Math.abs(offsetFrom(last, payday(b, paydayDay))) < Math.abs(offsetFrom(last, payday(a, paydayDay))) ? b : a));
  return payday(month + 1, paydayDay);
}

type Observed = Observation;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : sorted[middle - 1] + Math.round((sorted[middle] - sorted[middle - 1]) / 2);
}

// lenientIncome only. Two deposits from one payer on one day are two
// paychecks when it happens on most paydays (two jobs paid through one
// payroll name): each becomes its own stream, the bigger deposit of each day
// in one and the smaller in the other. Now and then, it is a bonus or a
// duplicate row: the deposit nearest the payer's typical amount is the
// paycheck and the rest are left out. Before this, either one rejected the
// whole stream (audit of #191).
function splitPaydays(observations: readonly Observed[]): Observed[][] {
  const byDay = new Map<number, Observed[]>();
  for (const observation of observations) byDay.set(observation.day, [...(byDay.get(observation.day) ?? []), observation]);
  const doubled = [...byDay.values()].filter((list) => list.length > 1);
  if (doubled.length === 0) return [[...observations]];
  const typical = median(observations.map(({ amount }) => amount));
  if (doubled.length < 3 || doubled.length * 2 < byDay.size) {
    return [[...byDay.values()].map((list) => list.reduce((a, b) => (Math.abs(b.amount - typical) < Math.abs(a.amount - typical) ? b : a)))];
  }
  // How many paychecks a payday usually has.
  const counts = new Map<number, number>();
  for (const list of doubled) counts.set(list.length, (counts.get(list.length) ?? 0) + 1);
  const jobs = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const streams: Observed[][] = Array.from({ length: jobs }, () => []);
  for (const list of byDay.values()) {
    if (list.length === jobs) [...list].sort((a, b) => b.amount - a.amount).forEach((observation, index) => streams[index].push(observation));
  }
  // Other days: each deposit to the stream nearest its amount, one a stream.
  const typicals = streams.map((stream) => median(stream.map(({ amount }) => amount)));
  for (const list of byDay.values()) {
    if (list.length === jobs) continue;
    const open = new Set(typicals.keys());
    for (const observation of [...list].sort((a, b) => b.amount - a.amount)) {
      const index = [...open].sort((a, b) => Math.abs(observation.amount - typicals[a]) - Math.abs(observation.amount - typicals[b]))[0];
      if (index === undefined) break;
      open.delete(index);
      streams[index].push(observation);
    }
  }
  return streams;
}

// When pay lands (Ben, Dec 7: learn each student's usual arrival day, since
// early-pay banks post 1 to 2 days early, and expect pay then; never call a
// paycheck late). From the last LANDS_PAYCHECKS paychecks within
// LANDS_MAX_DAYS of a scheduled payday, the latest any of them landed,
// relative to its payday: all four 2 days early is −2; three early and one on
// the day is 0. The latest, not the usual, so pay is never expected before it
// has been coming: one paycheck on time keeps the schedule. A Friday paid for
// a weekend payday counts as on the day (offsetFrom), so the payday the walk
// moves is never earlier than the student's bank has posted it. Fewer than
// three such paychecks: 0, the schedule as it is.
const LANDS_PAYCHECKS = 4;
const LANDS_MAX_DAYS = 3;

// How many days from its nearest scheduled payday a paycheck posted on `day` landed.
function landedOffset(estimate: Estimate, day: number): number {
  const next = dayOf(estimate.nextDate)!;
  if (estimate.cadence === "weekly" || estimate.cadence === "biweekly") {
    const step = estimate.cadence === "weekly" ? 7 : 14;
    return day - (next - Math.round((next - day) / step) * step);
  }
  const anchors: Payday[] =
    "paydayDays" in estimate ? [...estimate.paydayDays] : [("paydayDay" in estimate ? estimate.paydayDay : undefined) ?? dayOfMonth(next)];
  let best = Infinity;
  for (const month of [monthOf(day) - 1, monthOf(day), monthOf(day) + 1]) {
    for (const anchor of anchors) {
      const offset = offsetFrom(day, payday(month, anchor));
      if (Math.abs(offset) < Math.abs(best)) best = offset;
    }
  }
  return best;
}

function landsDays(estimate: Estimate, observations: readonly Observed[]): number {
  if (estimate.kind !== "income") return 0;
  const offsets = [...observations]
    .sort((a, b) => a.day - b.day)
    .map(({ day }) => landedOffset(estimate, day))
    .filter((offset) => Math.abs(offset) <= LANDS_MAX_DAYS)
    .slice(-LANDS_PAYCHECKS);
  return offsets.length < 3 ? 0 : Math.max(...offsets);
}

function estimateCandidate(
  identity: string,
  kind: RecurringCandidate["kind"],
  familySupport: boolean,
  observations: Observed[],
  today: number,
  lenientIncome = false,
): Estimate | undefined {
  if (observations.length < 3) return;
  observations.sort((a, b) => a.day - b.day);
  return strictEstimate(identity, kind, familySupport, observations, today) ??
    (lenientIncome ? lenientEstimate(identity, kind, familySupport, observations, today) : undefined);
}

// What a paycheck is (income only), from the recent paychecks: the last
// RECENT_PAY_DAYS before the latest, at least the last three.
//
// Why 62 days: about two months. Long enough to hold 4 to 5 every-two-weeks
// or 8 to 9 weekly paychecks, so one odd week (a shift missed, a short
// holiday week) is not the whole picture. Short enough that a raise or a cut
// shows within two months, and old hours drop out: the $95 weeks before a
// campus job's hours went up are not what is counted in December. Monthly pay
// has only 2 paychecks in 62 days (3 with the at-least-three rule), too few
// to leave one out, so it is counted at the lowest.
//
// Any paycheck under half the recent median is left out (a partial paycheck,
// a reimbursement), never the latest. The median of the rest is the typical
// paycheck (amountCents). What safe to spend counts (lowestCents, Ben, Dec 7):
// with at least SECOND_LOWEST_MIN paychecks, the second lowest, so one odd
// week is not budgeted as the norm; with fewer, the lowest. Never above the
// median. A latest paycheck under half the median is a sharp drop (a cut, or
// hours gone): it is counted at once, as before, since counting it is the
// safe side, and waiting for a second one would budget pay that stopped.
const RECENT_PAY_DAYS = 62;
const LOW_PAY_SHARE = 0.5;
const SECOND_LOWEST_MIN = 4;

function payAmounts(observations: readonly Observed[]): { amountCents: number; lowestCents: number } {
  const last = observations[observations.length - 1];
  let recent = observations.filter(({ day }) => day >= last.day - RECENT_PAY_DAYS);
  if (recent.length < 3) recent = observations.slice(-3);
  const typical = median(recent.map(({ amount }) => amount));
  const regular = recent.filter((observation) => observation === last || observation.amount >= typical * LOW_PAY_SHARE).map(({ amount }) => amount);
  const sorted = [...regular].sort((a, b) => a - b);
  const amountCents = median(regular);
  const counted = last.amount < typical * LOW_PAY_SHARE ? last.amount : sorted.length >= SECOND_LOWEST_MIN ? sorted[1] : sorted[0];
  return { amountCents, lowestCents: Math.min(counted, amountCents) };
}

// Utilities that follow use (the electric bill is $60 in May and $190 in
// January) come on a steady day for amounts the 30% band rejects (bench of
// Dec 6). Their schedule is read from the dates alone, and the bill is
// counted at the most it was in the last three months (VARIABLE_BILL_DAYS
// before the latest, at least the last three), so it is never short.
const VARIABLE_BILLS = new Set([
  "RENT_AND_UTILITIES_GAS_AND_ELECTRICITY",
  "RENT_AND_UTILITIES_WATER",
  "RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT",
  "RENT_AND_UTILITIES_INTERNET_AND_CABLE",
  "RENT_AND_UTILITIES_TELEPHONE",
]);
const VARIABLE_BILL_DAYS = 92;

function variableBill(observations: readonly Observed[]): { amountCents: number; lowestCents: number } {
  const last = observations[observations.length - 1];
  let recent = observations.filter(({ day }) => day >= last.day - VARIABLE_BILL_DAYS);
  if (recent.length < 3) recent = observations.slice(-3);
  const amounts = recent.map(({ amount }) => amount);
  return { amountCents: Math.max(...amounts), lowestCents: Math.min(...amounts) };
}

// share: how far each amount may be from the median, or null to accept any
// (lenientIncome, which reads the schedule from dates alone).
function candidateBase(identity: string, kind: RecurringCandidate["kind"], familySupport: boolean, observations: readonly Observed[], share: number | null) {
  const last = observations[observations.length - 1];
  const amounts = observations.map((row) => row.amount).sort((a, b) => a - b);
  const typical = median(amounts);
  const variable = kind === "bill" && last.detail !== null && VARIABLE_BILLS.has(last.detail);
  if (share !== null && !variable && amounts.some((amount) => Math.abs(amount - typical) > Math.max(50, typical * share))) return;
  const pay = kind === "income" ? payAmounts(observations) : variable ? variableBill(observations) : { amountCents: typical, lowestCents: amounts[0] };
  return {
    key: payerKey(identity),
    name: last.name, kind, ...pay, occurrences: observations.length,
    ...(familySupport ? { familySupport: true } as const : {}),
    ...(last.detail ? { categoryDetailed: last.detail } : {}),
  };
}

function strictEstimate(
  identity: string,
  kind: RecurringCandidate["kind"],
  familySupport: boolean,
  observations: readonly Observed[],
  today: number,
): Estimate | undefined {
  const candidate = candidateBase(identity, kind, familySupport, observations, AMOUNT_SHARE);
  if (!candidate) return;
  const first = observations[0].day;
  const dates = observations.map(({ day }) => day);
  const semi = kind === "income" ? semimonthlyFit(dates, today) : undefined;
  for (const { cadence, days, tolerance } of PATTERNS) {
    const expected = (index: number) => days === null ? plusMonths(first, index) : first + index * days;
    if (!dates.every((day, index) => Math.abs(day - expected(index)) <= tolerance)) continue;
    const next = expected(dates.length);
    if (next < today - tolerance) continue;
    const error = dates.reduce((sum, day, index) => sum + Math.abs(day - expected(index)), 0);
    if (cadence === "biweekly" && semi && semi.error < error) break;
    if (cadence === "monthly") {
      if (kind !== "income") return { ...candidate, cadence, paydayDay: paydayDayOf(dates, first), nextDate: iso(next) };
      // Pay: the payday from every deposit (monthlyPayday), and the next one on it.
      const paydayDay = monthlyPayday(dates);
      const nextPay = nextMonthlyPayday(dates[dates.length - 1], paydayDay);
      if (nextPay < today - tolerance) continue;
      return { ...candidate, cadence, paydayDay, nextDate: iso(nextPay) };
    }
    return { ...candidate, cadence, nextDate: iso(next) };
  }
  if (semi) {
    return { ...candidate, cadence: "semimonthly", paydayDays: semi.paydayDays, nextDate: iso(semi.next) };
  }
}

// lenientIncome's second try (DetectOptions). The schedule comes from the
// dates alone: each deposit goes to its nearest scheduled payday (slot k,
// at(k)), and a deposit that is not a paycheck is left out instead of
// rejecting the stream (audit of #191: a raise, one bonus, one reimbursement
// or a duplicate row each gave no income at all). Left out: a deposit far
// from any payday (`fits` says "off"), a second deposit on one payday (the
// one nearer the date stays), and past the one paycheck allowed off its slot
// (a holiday), any other, or one off its slot for under half the typical
// paycheck. At most a quarter of the deposits (one when there are fewer than
// eight) may be left out, at least three paychecks must stay, and at most one
// payday between the first and last seen may have nothing near it.
type Fit = "on" | "near" | "off";
type Slots = { at: (k: number) => number; near: (day: number) => number; calendar: boolean };
type Placed = { observation: Observed; k: number; offset: number; fit: Fit };

function fitSlots(observations: readonly Observed[], slots: Slots, fits: (offset: number) => Fit, late: number, today: number) {
  const typical = median(observations.map(({ amount }) => amount));
  const placed: Placed[] = observations.map((observation) => {
    const guess = slots.near(observation.day);
    let k = guess;
    let offset = Infinity;
    for (let index = guess - 2; index <= guess + 2; index += 1) {
      const scheduled = slots.at(index);
      const off = slots.calendar ? offsetFrom(observation.day, scheduled) : observation.day - scheduled;
      if (Math.abs(off) < Math.abs(offset)) [k, offset] = [index, off];
    }
    return { observation, k, offset, fit: fits(offset) };
  });
  const bySlot = new Map<number, Placed>();
  for (const place of placed) {
    if (place.fit === "off") continue;
    const other = bySlot.get(place.k);
    const closer = !other || Math.abs(place.offset) < Math.abs(other.offset) ||
      (Math.abs(place.offset) === Math.abs(other.offset) && Math.abs(place.observation.amount - typical) < Math.abs(other.observation.amount - typical));
    if (closer) bySlot.set(place.k, place);
  }
  let nearSlot = 0;
  const paychecks = [...bySlot.values()]
    .sort((a, b) => a.k - b.k)
    .filter((place) => place.fit === "on" || (place.observation.amount >= typical * LOW_PAY_SHARE && ++nearSlot <= 1));
  const leftOut = observations.length - paychecks.length;
  if (paychecks.length < 3 || leftOut > Math.max(1, Math.floor(observations.length / 4))) return;
  const firstK = paychecks[0].k;
  const lastK = paychecks[paychecks.length - 1].k;
  const reached = new Set(placed.filter((place) => place.fit !== "off").map((place) => place.k));
  let skipped = 0;
  for (let k = firstK; k <= lastK; k += 1) if (!reached.has(k)) skipped += 1;
  if (skipped > 1) return;
  const next = slots.at(lastK + 1);
  if (next < today - late) return;
  const error = paychecks.reduce((sum, place) => sum + Math.abs(place.offset), 0) + leftOut * (late + 1);
  return { kept: paychecks.map((place) => place.observation), next, error, lastK, at: slots.at };
}

function lenientEstimate(
  identity: string,
  kind: RecurringCandidate["kind"],
  familySupport: boolean,
  observations: readonly Observed[],
  today: number,
): Estimate | undefined {
  const base = monthOf(observations[0].day);
  const fitsWithin = (tolerance: number, late: number) => (offset: number): Fit =>
    Math.abs(offset) <= tolerance ? "on" : Math.abs(offset) <= late ? "near" : "off";
  const build = (kept: Observed[]) => candidateBase(identity, kind, familySupport, kept, null)!;

  // Twice a month: pay comes early (before a weekend or holiday) far more
  // often than late, so on time is 3 days early to 1 late, and the one
  // paycheck off its slot may be up to 5 days early or 4 late.
  let semi: { fit: NonNullable<ReturnType<typeof fitSlots>>; paydayDays: readonly [Payday, Payday] } | undefined;
  if (observations.length >= 4) {
    const semiFits = (offset: number): Fit => (offset >= -3 && offset <= 1 ? "on" : offset >= -5 && offset <= 4 ? "near" : "off");
    for (let early = 1; early <= 21; early += 1) {
      // Month end first, so a tie keeps the calendar convention.
      const later: Payday[] = ["last", ...Array.from({ length: Math.max(0, 21 - early) }, (_, index) => early + 10 + index)];
      for (const lateDay of later) {
        const minLate = lateDay === "last" ? 28 : Math.min(28, lateDay);
        if (Math.min(minLate - early, 28 - minLate + early) < 10) continue;
        const paydayDays = [early, lateDay] as const;
        const middle = (early + (lateDay === "last" ? 30 : lateDay)) / 2;
        const fit = fitSlots(observations, {
          at: (k) => payday(base + Math.floor(k / 2), paydayDays[((k % 2) + 2) % 2]),
          near: (day) => 2 * (monthOf(day) - base) + (dayOfMonth(day) > middle ? 1 : 0),
          calendar: true,
        }, semiFits, 3, today);
        if (fit && fit.error < (semi?.fit.error ?? Infinity)) semi = { fit, paydayDays };
      }
    }
  }

  for (const { cadence, days, tolerance, late } of PATTERNS) {
    let best: NonNullable<ReturnType<typeof fitSlots>> | undefined;
    let paydayDay: Payday | undefined;
    if (days === null) {
      paydayDay = monthlyPayday(observations.map(({ day }) => day));
      const onDay = paydayDay;
      best = fitSlots(observations, { at: (k) => payday(base + k, onDay), near: (day) => monthOf(day) - base, calendar: true }, fitsWithin(tolerance, late), late, today);
    } else {
      // Every deposit is tried as the anchor, so the one off its slot can be any of them.
      for (const { day: anchor } of observations) {
        const fit = fitSlots(observations, { at: (k) => anchor + k * days, near: (day) => Math.round((day - anchor) / days), calendar: false }, fitsWithin(tolerance, late), late, today);
        if (fit && (!best || fit.error < best.error)) best = fit;
      }
    }
    if (!best) continue;
    if (cadence === "biweekly" && semi && semi.fit.error < best.error) break;
    if (cadence === "monthly") return { ...build(best.kept), cadence, paydayDay: paydayDay!, nextDate: iso(best.next) };
    return { ...build(best.kept), cadence, nextDate: iso(best.next) };
  }
  if (semi) {
    const { fit, paydayDays } = semi;
    const next = fit.next < today ? fit.at(fit.lastK + 2) : fit.next;
    return { ...build(fit.kept), cadence: "semimonthly", paydayDays, nextDate: iso(next) };
  }
}
