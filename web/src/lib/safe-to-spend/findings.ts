import "server-only";
import type { Student } from "@/lib/api/auth";
import type { BankFindings } from "@/lib/api/safe-to-spend";
import { loadBudget } from "@/lib/budget/store";
import { initializeAnswers, loadSafeToSpend, recentTransactions, type StoreResult } from "@/lib/plaid/store";
import { inferSetup } from "./infer";

// How far back Cense reads to learn pay and bills: enough for three sightings
// of a monthly bill (the detector's minimum) plus a semester's tuition.
const READ_DAYS = 124;
// Answers are saved from the bank only when its history reaches back at least
// this far. Plaid's first pull right after linking can hold a few days or
// nothing at all (PRODUCT_NOT_READY), and answering from that would save every
// bill as "none": rent never reserved, and the answers never asked again. The
// stand-in bank's sample month is always at least 24 days old.
const MIN_HISTORY_DAYS = 21;
// Last month is shown for "Looks right?" only when the history starts in its
// first week, so a half month is never confirmed as the whole month.
const MONTH_START_SLACK_DAYS = 7;
const DAY_MS = 86_400_000;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

function easternDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// Shared server read for Home, Your money and the reading route. No Plaid
// network call: inference uses the student's stored transactions. The initial
// write is conditional under the bank-link lock; manual answers always win.
export async function loadBankFindings(student: Student, now = new Date()): Promise<StoreResult<BankFindings | null>> {
  const before = await loadSafeToSpend(student);
  if (!before.ok) return before;
  if (!before.value) return { ok: true, value: null };

  if (before.value.status !== "active") return { ok: true, value: {
    findings: [], answeredFromBank: false, enoughHistory: false, safeToSpend: before.value, lastMonth: null,
  } };
  const rows = await recentTransactions(student, READ_DAYS);
  if (!rows.ok) {
    if (!before.value.answered) return rows;
    console.warn(JSON.stringify({ event: "bank_findings_read_failed" }));
    return { ok: true, value: { findings: [], answeredFromBank: false, enoughHistory: false, safeToSpend: before.value, lastMonth: null } };
  }
  const today = easternDate(now);
  const oldest = rows.value.reduce<string | null>((min, row) => (min === null || row.posted_on < min ? row.posted_on : min), null);
  const enoughHistory = oldest !== null && daysBetween(oldest, today) >= MIN_HISTORY_DAYS;

  // Too little history to answer from: nothing is saved, and a student who
  // has not answered yet is sent to the questions.
  if (!enoughHistory && !before.value.answered) {
    console.warn(JSON.stringify({ event: "bank_findings_thin_history", days: oldest === null ? 0 : daysBetween(oldest, today) }));
    const body: BankFindings = { findings: [], answeredFromBank: false, enoughHistory: false, safeToSpend: before.value, lastMonth: null };
    return { ok: true, value: body };
  }

  const inferred = inferSetup(rows.value, today);
  const { bills } = inferred;
  let answeredFromBank = false;
  if (!before.value.answered) {
    const saved = await initializeAnswers(student, { bills, setAsideCents: before.value.setAsideCents }, before.value.linkedAt);
    if (!saved.ok) return saved;
    answeredFromBank = saved.value;
  }

  const after = await loadSafeToSpend(student);
  if (!after.ok) return after;
  if (!after.value) return { ok: true, value: null };
  if (after.value.linkedAt !== before.value.linkedAt) return { ok: true, value: {
    findings: [], answeredFromBank: false, enoughHistory: false, safeToSpend: after.value, lastMonth: null,
  } };
  // Re-read even when initialization loses a race. Current manual answers
  // determine both the number and which missing findings are suppressed.
  const paid = new Set<string>(after.value.answered ? after.value.bills.filter((b) => b.coveredBy !== "none").map((b) => b.bill) : []);
  const findings = inferred.findings.filter((finding) => finding.found || !paid.has(finding.kind));
  // Last month, for "Looks right?". Extra: a failed read, or a history that
  // does not cover the month, leaves it out and the findings still show.
  const budget = await loadBudget(student, after.value.setAsideCents);
  if (!budget.ok) console.warn(JSON.stringify({ event: "bank_findings_budget_read_failed" }));
  const covered = budget.ok && oldest !== null && daysBetween(budget.value.month, oldest) <= MONTH_START_SLACK_DAYS;
  const body: BankFindings = { findings, answeredFromBank, enoughHistory, safeToSpend: after.value, lastMonth: budget.ok && covered ? budget.value : null };
  return { ok: true, value: body };
}
