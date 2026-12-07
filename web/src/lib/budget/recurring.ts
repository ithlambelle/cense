import "server-only";

import { createHash } from "node:crypto";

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
  amountCents: number;
  // The smallest amount matched (never under 70% of amountCents, 50% for
  // income read with lenientIncome).
  lowestCents: number;
  // Plaid's detailed category of the latest payment, when it has one: safe
  // to spend v2 leaves out a found bill the student already answered for
  // (rent, phone), by this category.
  categoryDetailed?: string;
  nextDate: string;
  occurrences: number;
} & (
  | { cadence: "weekly" | "biweekly" }
  // paydayDay: the day of the month it is paid, or "last" when every
  // observation fell on its month's last day.
  | { cadence: "monthly"; paydayDay?: Payday }
  | { cadence: "semimonthly"; paydayDays: readonly [Payday, Payday] }
);

type Payday = number | "last";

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
const STUDENT_LOAN = "LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT";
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
// Amounts may be this far from the median (lenientIncome widens it for pay
// that varies with hours; the lowest is what safe to spend counts).
const AMOUNT_SHARE = 0.3;
const LENIENT_AMOUNT_SHARE = 0.5;

export type DetectOptions = {
  // Safe to spend v2 builds its number on income, so an ordinary irregularity
  // must not drop a paycheck. When the strict schedule finds no fit, income is
  // tried again allowing one paycheck off its slot by up to `late` days (a
  // Friday holiday posted Monday), one skipped paycheck between two seen, the
  // next one up to `late` days overdue (Friday's pay not in by Sunday), and
  // amounts within 50% of the median. Bills, and every other caller (bank
  // findings, the setup reading), keep the strict rules.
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
  type Observation = { day: number; amount: number; name: string; detail: string | null };
  type Group = { kind: RecurringCandidate["kind"]; familySupport: boolean; unnamed: boolean; observations: Observation[] };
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
    const studentLoan = row.category === "LOAN_PAYMENTS" && detail === STUDENT_LOAN;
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
      (row.category === "LOAN_PAYMENTS" && !studentLoan)) {
      continue;
    }
    if (!merchant && !transferParty && kind === "bill" && !studentLoan) continue;
    seen.add(row.transaction_id);
    const transferName = kind === "income" ? "Family support" : "Recurring payment";
    const name = transferParty && transferParty !== merchant ? transferName : merchant ||
      (studentLoan ? "Student loan payment" : deposit ? "Deposit" : "Income");
    const knownSource = transferParty || merchant;
    const source = knownSource ? knownSource.normalize("NFKC").toLowerCase() : detail ?? row.category;
    const unnamed = !knownSource;
    const identity = JSON.stringify([row.account_id, kind, source, ...(unnamed || familySupport ? [unnamed, familySupport] : [])]);
    const group = groups.get(identity) ?? { kind, familySupport, unnamed, observations: [] };
    group.observations.push({ day, amount, name, detail: detail ?? null });
    groups.set(identity, group);
  }

  const candidates: RecurringCandidate[] = [];
  for (const [identity, { kind, familySupport, unnamed, observations }] of groups) {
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
    for (const band of bands) {
      const key = unnamed ? JSON.stringify([identity, band[0].amount]) : identity;
      const candidate = estimateCandidate(key, kind, familySupport, band, today, options.lenientIncome === true && kind === "income");
      if (candidate) candidates.push(candidate);
    }
  }
  return candidates.sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.key.localeCompare(b.key));
}

function payday(month: number, day: Payday): number {
  const last = new Date(Date.UTC(Math.floor(month / 12), month % 12 + 1, 0));
  last.setUTCDate(day === "last" ? last.getUTCDate() : Math.min(day, last.getUTCDate()));
  return last.getTime() / DAY;
}

function semimonthlyFit(days: readonly number[], today: number, lenient = false) {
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
        let outliers = 0;
        for (const [index, posted] of days.entries()) {
          const offset = posted - scheduled(index);
          // Lenient: one paycheck may be up to 5 days early or 4 late.
          if ((offset < -3 || offset > 1) && (!lenient || offset < -5 || offset > 4 || ++outliers > 1)) {
            error = Infinity;
            break;
          }
          error += Math.abs(offset);
        }
        const next = scheduled(days.length);
        if (next >= today - (lenient ? 3 : 1) && error < (best?.error ?? Infinity)) {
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
// day (the 28th in February, then the 31st), else the anchor's own day.
function paydayDayOf(days: readonly number[], anchor: number): Payday {
  return days.every(isLastDay) ? "last" : dayOfMonth(anchor);
}

type Observed = { day: number; amount: number; name: string; detail: string | null };

function estimateCandidate(
  identity: string,
  kind: RecurringCandidate["kind"],
  familySupport: boolean,
  observations: Observed[],
  today: number,
  lenientIncome = false,
): RecurringCandidate | undefined {
  if (observations.length < 3) return;
  observations.sort((a, b) => a.day - b.day);
  return strictEstimate(identity, kind, familySupport, observations, today) ??
    (lenientIncome ? lenientEstimate(identity, kind, familySupport, observations, today) : undefined);
}

function candidateBase(identity: string, kind: RecurringCandidate["kind"], familySupport: boolean, observations: readonly Observed[], share: number) {
  const last = observations[observations.length - 1];
  const amounts = observations.map((row) => row.amount).sort((a, b) => a - b);
  const middle = Math.floor(amounts.length / 2);
  const amountCents = amounts.length % 2 ? amounts[middle] : amounts[middle - 1] + Math.round((amounts[middle] - amounts[middle - 1]) / 2);
  if (amounts.some((amount) => Math.abs(amount - amountCents) > Math.max(50, amountCents * share))) return;
  return {
    key: createHash("sha256").update(identity).digest("hex"),
    name: last.name, kind, amountCents, lowestCents: amounts[0], occurrences: observations.length,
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
): RecurringCandidate | undefined {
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
    if (cadence === "monthly") return { ...candidate, cadence, paydayDay: paydayDayOf(dates, first), nextDate: iso(next) };
    return { ...candidate, cadence, nextDate: iso(next) };
  }
  if (semi) {
    return { ...candidate, cadence: "semimonthly", paydayDays: semi.paydayDays, nextDate: iso(semi.next) };
  }
}

// lenientIncome's second try (DetectOptions). Each observation goes to its
// nearest slot from an anchor; every observation is tried as the anchor, so
// the off-slot paycheck can be any of them, and the best fit wins.
function lenientEstimate(
  identity: string,
  kind: RecurringCandidate["kind"],
  familySupport: boolean,
  observations: readonly Observed[],
  today: number,
): RecurringCandidate | undefined {
  const candidate = candidateBase(identity, kind, familySupport, observations, LENIENT_AMOUNT_SHARE);
  if (!candidate) return;
  const dates = observations.map(({ day }) => day);
  const semi = semimonthlyFit(dates, today, true);
  for (const { cadence, days, tolerance, late } of PATTERNS) {
    const slot = (anchor: number, index: number) => days === null ? plusMonths(anchor, index) : anchor + index * days;
    const step = days ?? 30.44;
    let best: { next: number; error: number; anchor: number } | undefined;
    for (const anchor of dates) {
      const slots: number[] = [];
      let error = 0;
      let outliers = 0;
      for (const day of dates) {
        const guess = Math.round((day - anchor) / step);
        const index = [guess - 1, guess, guess + 1].reduce((a, b) => (Math.abs(day - slot(anchor, b)) < Math.abs(day - slot(anchor, a)) ? b : a));
        const offset = Math.abs(day - slot(anchor, index));
        if (offset > late || (offset > tolerance && ++outliers > 1)) {
          error = Infinity;
          break;
        }
        slots.push(index);
        error += offset;
      }
      if (error === Infinity) continue;
      // One paycheck a slot, and at most one slot skipped between the first and last seen.
      const span = slots[slots.length - 1] - slots[0] + 1;
      if (new Set(slots).size !== slots.length || span - slots.length > 1) continue;
      const next = slot(anchor, slots[slots.length - 1] + 1);
      if (next < today - late) continue;
      if (!best || error < best.error) best = { next, error, anchor };
    }
    if (!best) continue;
    if (cadence === "biweekly" && semi && semi.error < best.error) break;
    if (cadence === "monthly") return { ...candidate, cadence, paydayDay: paydayDayOf(dates, best.anchor), nextDate: iso(best.next) };
    return { ...candidate, cadence, nextDate: iso(best.next) };
  }
  if (semi) {
    return { ...candidate, cadence: "semimonthly", paydayDays: semi.paydayDays, nextDate: iso(semi.next) };
  }
}
