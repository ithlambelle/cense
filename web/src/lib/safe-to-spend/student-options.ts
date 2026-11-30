import { dollarsToCents } from "../money";
import { MAX_MONTHLY_CENTS, type Bill, type CoveredBy } from "./compute";
export const SAVING_PERIODS = { monthly: "Each month", daily: "Each day", yearly: "Each year", weekly: "Each weekly paycheck", fortnightly: "Each paycheck — every 2 weeks", twiceMonthly: "Each paycheck — twice a month" } as const;
export type SavingPeriod = keyof typeof SAVING_PERIODS;
const MONTHLY_FACTOR: Record<SavingPeriod, number> = { monthly: 1, daily: 365 / 12, yearly: 1 / 12, weekly: 52 / 12, fortnightly: 26 / 12, twiceMonthly: 2 };
export function monthlySaving(value: string, period: SavingPeriod): number | null {
  if (!value.trim()) return 0;
  const cents = dollarsToCents(value, { minCents: 0, maxCents: 120_000_000 });
  if (cents === null) return null;
  const monthly = Math.round(cents * MONTHLY_FACTOR[period]);
  return Number.isSafeInteger(monthly) && monthly <= MAX_MONTHLY_CENTS ? monthly : null;
}
export function studentCoverageLabel(bill: Bill, who: CoveredBy): string {
  if (who === "none") return bill === "rent" ? "I don’t pay separate rent or dorm costs" : bill === "car" ? "I have no car or transport costs" : bill === "tuition" ? "No current payment — aid, loans or not enrolled" : "I don’t pay this";
  if (who === "me") return bill === "rent" ? "I pay rent or dorm housing" : bill === "car" ? "I pay for a car or public transit" : "I pay it";
  return who === "family" ? "Family covers it" : "I pay part of it";
}
export const STUDENT_BILL_HELP: Partial<Record<Bill, string>> = {
  rent: "Dorm housing counts too. If it is included in the tuition amount you enter, do not count it again here.",
  tuition: "Enter only your current out-of-pocket tuition payment. Federal/private loans, grants and scholarships paid to the school are funding, not monthly cash income. Future loan repayments are separate from tuition; this setup does not track them as a loan schedule.",
  groceries: "Groceries usually have no due date. We spread your monthly estimate across the budget window.",
  car: "No car? Include public transit here instead. Enter your own monthly transport costs. A payment day is optional for a fixed car payment; leave it blank for ongoing transit or fuel spending.",
};
