import { moneyAmount } from "@/lib/money";

import type { Bill, CoveredBy } from "./compute";
import { BEYOND_CUSHION_MIN_CENTS, ROLLOVER_NOTE_MIN_CENTS, type LongCadence, type PayCadence, type PlanStream, type Rollover, type SafeToSpendPlan } from "./plan";

// The words of the safe-to-spend screens, from Flow C (Figma 222:2041,
// 222:2090, 222:2133). Kept short: in-app copy is read on a phone.

export const BILL_COPY: Record<Bill, { label: string; question: string; amountLabel: string }> = {
  rent: { label: "Rent", question: "Who covers your rent?", amountLabel: "Your rent each month" },
  phone: { label: "Phone", question: "Who covers your phone?", amountLabel: "Your phone bill each month" },
  // Asked per semester (Ben, Oct 27); the sum uses its monthly figure.
  tuition: { label: "Tuition", question: "Who covers your tuition?", amountLabel: "Your tuition each semester" },
  groceries: { label: "Groceries", question: "Who covers your groceries?", amountLabel: "Your groceries each month" },
  car: { label: "Car", question: "Who covers your car?", amountLabel: "Your car costs each month" },
};

// "Split" asks for the student's own part, so no 50/50 is assumed.
export const SHARE_LABEL = "Your share each month";
export const SEMESTER_SHARE_LABEL = "Your share each semester";
// The day a monthly bill is due: safe to spend keeps back each date that falls
// in the next 30 days.
export const DUE_DAY_LABEL = "Due on day";

export const COVERED_BY_LABELS: Record<CoveredBy, string> = {
  me: "Me",
  family: "Family",
  split: "Split",
  none: "Not applicable",
};

export const SAFE_TO_SPEND_COPY = {
  preview: "Preview",
  // Shown only where PLAID_ENV is sandbox (test banks). With real banks for
  // the pilot, the note goes and the invitation says what it reads.
  sandboxNote: "Sandbox only, no live data",
  inviteTitle: "See what’s safe to spend",
  inviteBody: "A daily number from a sandbox bank. No real bank data.",
  inviteBodyLive: "A daily number from your bank. Read only.",
  // "Link your bank" (Flow 5 C1, 821:9643; the same screen as Flow 1 E1,
  // 821:8502). Reads up to 2 years at link and keeps it while linked (Ben,
  // Nov 22; #134 and #135). Merge this right after #135.
  connectTitle: "Link your bank",
  connectBody: "So Cense can find your next step and what’s safe to spend.",
  consent: [
    {
      title: "Read only",
      body: "We read balances and up to 2 years of transactions to find your bills and income. We can’t move money.",
    },
    { title: "Private", body: "We never see your bank login." },
    { title: "Yours to delete", body: "We keep it only while you’re linked. Disconnect anytime and we delete it all." },
  ],
  connectAction: "Link your bank",
  connectSkip: "Skip for now",
  securedBy: "Secured by Plaid.",
  // By the Link button (Ben, Dec 4): who takes the sign-in. Plaid Link takes
  // it, or for OAuth banks (Chase, Bank of America and most large banks) hands
  // it to the bank's own site; either way it never reaches Cense. The Private
  // row above already says we never see the login.
  connectTrust: "You sign in to your bank through Plaid or your bank, never Cense.",
  // Plaid's notice (its launch checklist asks apps to give one before Link).
  plaidPrivacy: "How Plaid handles your data",
  // Home, in production, for a student who cannot link a bank yet. One quiet
  // line, no button (Ben, Dec 4). linkSoon: outside the pilot. linkFull: in
  // the pilot with no room left (their own allowance or the team's budget),
  // so "opening to more students" would not be true for them.
  linkSoon: "Bank linking is opening to more students soon.",
  linkFull: "To link a bank, ask the Cense team for a new pilot spot.",
  // The footer's second sentence (821:9662), ending in the policy link.
  privacyAgree: "By continuing you agree to the",
  privacyPolicy: "Privacy Policy",
  familyNote: "Family support counts as income.",
  setAsideTitle: "Anything to keep aside each month?",
  // D4 (Flow D, 709:1427).
  setAsideBody: "Savings or a cushion. We leave this out of your Safe to spend.",
  setAsideLabel: "Set aside each month",
  // Under a $0 when no account is counted (Ben, Dec 4: one line).
  noneCounted: "No account counted.",
  noneCountedLink: "Choose in Profile.",
  reconnect: "Your bank needs you to sign in again.",
  relink: "Your bank connection ended.",
  // Production pilot, no room left for a new link (lib/plaid/offer.ts).
  pilotNoRoom: "To connect a bank again, ask the Cense team for a new pilot spot.",
  pilotLastLink: "You can’t connect a bank again without a new pilot spot.",
  // Production pilot: the exchange failed after it used the student's spot.
  pilotLinkFailed: "That didn’t connect. The Cense team will reset your spot.",
  lastNumbers: "Until then, these are the last numbers we read.",
  plaidCopy: "Plaid keeps its own copy of what it shared. Manage it at my.plaid.com.",
} as const;

// Safe to spend v2 (plan.ts): the words around the planner's numbers. Each
// takes the plan's own fields; nothing here works a number out again.
const CADENCE_WORDS: Record<PayCadence, string> = {
  weekly: "every week",
  biweekly: "every two weeks",
  semimonthly: "twice a month",
  monthly: "every month",
};

// "Jan 1"
export function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// The cushion's ready day: "Jan 16", or "Dec 3, 2027" when it is most of a
// year away, so it never reads as a day that has passed (design review, Dec 8).
export function readyDate(date: string, today: string): string {
  const days = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  if (days < 300) return shortDate(date);
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// Whole dollars, rounded down: a note is never more generous than the math.
const dollarsDown = (cents: number) => moneyAmount(Math.floor(cents / 100) * 100);

export const PLAN_COPY = {
  noPaycheck: "We couldn’t find your paycheck",
  // While "Is this your paycheck?" or "New job?" is on screen, "couldn't
  // find" would contradict the card under it (design review, Dec 8).
  answerBelow: "Answer below to count your pay",
  // Income unknown: the read failed, or the bank has not sent enough yet.
  payUnread: "We couldn’t read your latest pay",
  payReading: "Still reading your pay",
  overdrawn: "Your balance is below $0",
  overIncome: "Bills and savings are more than your pay",
  // The least the student is sure of is $0 and there are no bills (Dec 8):
  // "more than your pay" would not be true.
  leastZero: "The least you’re sure of is $0",
  // The cushion's reason for a student with no payday (Dec 8).
  cushionWhy: "so bills never wait on payday",
  cushionWhyNoPayday: "so bills are paid on time",
  fromPay: "From your pay",
  // A $0 because spending earlier this month used it all (Ben, Dec 8).
  usedUp: "This month’s spending money is used up",
  pay: "Pay",
  family: "Family money",
  billsEachMonth: "Bills each month",
  // Was "Left each month" (Ben, Dec 9: "Left" named four different numbers).
  leftEachMonth: "Spending money each month",
  pace: "Your daily amount",
  coveringCards: "Covering your card balance",
  // Income with no schedule (Dec 7): no pay is counted before it lands.
  onHand: "Counting only money you have now",
  // The pay row for "the least you're sure you'll make in a month" (Dec 7).
  leastPay: "The least you’re sure you’ll make",
  // Numbers typed on Your money's This month count here too (Ben, Dec 8).
  typedOnThisMonth: "You typed on This month",
  typedNeeds: "You typed on This month",
  // Ben's copy (Dec 7): underestimating is fine, it just means extra money.
  leastNote: "If you make more, it’s extra.",
  // Monthly payments found in the bank that no answer covers.
  foundBills: "Bills we found",
  // Bills every 3, 6 or 12 months found in 2 years of history (Dec 7).
  longBills: "Bills every few months",
  // Ben, Dec 4: "estimate the lowest... and then note that clearly". Since
  // Dec 7 the counted paycheck is the second lowest of the last two months
  // (the lowest with fewer than four), so "lowest" and "never" would not be
  // true. Wording exactly as Ben wrote it (Dec 7).
  lowPay: "Counted based on a low recent paycheck, so you’re rarely short. Extra pay is a bonus.",
  // The look-ahead's rows (Ben, Dec 6: show why the number is under the pace).
  payIn: "Pay coming in",
  billsDue: "Bills due",
  setAsideDaily: "Set aside day by day",
  // This month's rows (Ben, Dec 7: rollover within the month).
  spendingMoney: "Spending money",
  // How it adds up's last part when this month's rows lead (Ben, Dec 9: one
  // chain, top to bottom, and "Left" for no other number): today's pay,
  // bills and savings, so the student sees what next month starts from.
  payNow: "Your pay now",
  spentSoFar: "Spent so far",
  // Money not spent earlier this month that the bills still need.
  keptForBills: "Kept for bills",
  // Ben, Dec 7: the first tier of an emergency fund, so bills never wait on payday.
  billCushion: "Bill cushion",
  paceLessCushion: "Your daily amount − bill cushion",
} as const;

// "Building a $180 bill cushion by Dec 31, so bills never wait on payday",
// or null when none is needed. Ben, Dec 7: "student won't understand what
// this cushion means. Education must be built in." So the line says why in
// plain words, and an "i" beside it opens cushionExplainer (BillCushionInfo).
export function cushionLine(plan: SafeToSpendPlan): string | null {
  const cushion = plan.cushion;
  if (cushion === null) return null;
  const line = `Building a ${dollarsDown(cushion.neededCents)} bill cushion`;
  return `${cushion.readyBy === null ? line : `${line} by ${readyDate(cushion.readyBy, plan.today)}`}, ${noPayday(plan) ? PLAN_COPY.cushionWhyNoPayday : PLAN_COPY.cushionWhy}`;
}

// With no paycheck on a schedule (the least the student is sure of is the
// income), there is no payday to name (audit, Dec 8).
const noPayday = (plan: SafeToSpendPlan) => plan.streams.length === 0;

// The info button's name and the explainer's title.
export const CUSHION_INFO_TITLE = "What’s a bill cushion?";

// The explainer behind the "i": what it is, how it is built, why. Three
// short lines at most (ruthless brevity), every amount one of the plan's own
// fields, so it never disagrees with the line beside it. The last line is true
// for a student with no rent too (Dec 7). Null with no cushion.
export function cushionExplainer(plan: SafeToSpendPlan): string[] | null {
  const cushion = plan.cushion;
  if (cushion === null) return null;
  const until = cushion.readyBy === null ? "until it’s built" : `until ${readyDate(cushion.readyBy, plan.today)}`;
  return [
    noPayday(plan)
      ? `A ${dollarsDown(cushion.neededCents)} cushion is money kept in your account, so bills are paid on time.`
      : `A ${dollarsDown(cushion.neededCents)} cushion is money kept in your account, so bills due before payday are paid on time.`,
    `We set aside ${moneyAmount(cushion.dailyCents)} a day ${until}. Then your full daily amount comes back.`,
    noPayday(plan) ? "So you’re never waiting on money to come in to pay your bills." : "So you’re never waiting on a paycheck to pay your bills.",
  ];
}

// "$7.20 a day × 25 days": the cushion's part of this month.
export function cushionDaysLine(dailyCents: number, days: number): string {
  return `${moneyAmount(dailyCents)} a day × ${days} ${days === 1 ? "day" : "days"}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "Your December": the heading of this month's rows.
export function monthTitle(today: string): string {
  return `Your ${MONTHS[Number(today.slice(5, 7)) - 1]}`;
}

// "$13.48 a day × 31 days": how the month's spending money is made. When the
// month's pace was set on the 1st and today's pace is different (a paycheck
// since then moved the estimate), it says so, so the two rows never look like
// they disagree: "$13.48 a day × 31 days, your daily amount on Dec 1".
export function spendingMoneyLine(dailyCents: number, days: number, setOn: string | null = null, todayPaceCents: number | null = null): string {
  const line = cushionDaysLine(dailyCents, days);
  return setOn !== null && todayPaceCents !== dailyCents ? `${line}, set on ${shortDate(setOn)}` : line;
}

// This month's spending money, when pay counted since the 1st raised the
// pace from `paceFrom` (Dec 8): "$31.25 a day × 14 days from Dec 18", and
// what the days before had, when anything: ", $68 before". Otherwise
// spendingMoneyLine.
export function monthSpendingLine(month: Pick<Rollover, "paceDailyCents" | "paceSetOn" | "paceFrom" | "daysInMonth" | "monthSpendingCents">, todayPaceCents: number | null): string {
  if (month.paceFrom === null) return spendingMoneyLine(month.paceDailyCents, month.daysInMonth, month.paceSetOn, todayPaceCents);
  const days = month.daysInMonth - Number(month.paceFrom.slice(8)) + 1;
  const before = month.monthSpendingCents - month.paceDailyCents * days;
  const line = `${cushionDaysLine(month.paceDailyCents, days)} from ${shortDate(month.paceFrom)}`;
  return before > 0 ? `${line}, ${dollarsDown(before)} before` : line;
}

// "Left for 25 days".
// This month's last row when it leads How it adds up: "Still to spend, 23 days".
export function stillToSpend(days: number): string {
  return `Still to spend, ${days} ${days === 1 ? "day" : "days"}`;
}

// The number's line under it: "÷ 23 days left".
export function perDaysLeftLine(days: number): string {
  return `÷ ${days} ${days === 1 ? "day" : "days"} left`;
}

// Under "Spending money each month" when this month's amount was set on the
// 1st from different pay: "December keeps the amount set on Dec 1".
export function monthKeepsLine(today: string, setOn: string): string {
  return `${MONTHS[Number(today.slice(5, 7)) - 1]} keeps the amount set on ${shortDate(setOn)}`;
}

export function leftForDays(days: number): string {
  return `Left for ${days} ${days === 1 ? "day" : "days"}`;
}

// What money from earlier this month did to the number, at most one line:
// "Includes $12 you didn't spend this month", or "Lowered by $8 you spent
// over pace this month". Null when it is under $5 or the number is not
// this month's (the look-ahead lowered it, or there is no income).
export function rolloverLine(plan: SafeToSpendPlan): string | null {
  const rolled = plan.rollover?.rolledCents ?? 0;
  if (plan.limitedBy !== "pace" || Math.abs(rolled) < ROLLOVER_NOTE_MIN_CENTS) return null;
  return rolled > 0 ? `Includes ${dollarsDown(rolled)} you didn’t spend this month` : overspentLine(-rolled);
}

// "Lowered by $57 you overspent this month": a note under How it adds
// up, beside "Your daily amount", never on Home (Ben, Dec 8). Always $5 or more.
const overspentLine = (cents: number) => `Lowered by ${dollarsDown(cents)} you overspent this month`;

// Spending over the pace earlier this month left nothing for today: the
// number is $0 because this month's spending money is used up. Home says
// that, not why (Ben, Dec 8: "the user is not going to know what pace is"),
// and never "From your pay" over a $0. Why it went down is a note under How
// it adds up (rolloverLine), for a student who looks. Null otherwise.
function usedUpHeadline(plan: SafeToSpendPlan): string | null {
  const month = plan.rollover;
  if (plan.limitedBy !== "pace" || month === null || month.rolledCents >= 0 || plan.dailyCents > 0) return null;
  return PLAN_COPY.usedUp;
}

// "Your cash through Dec 18": the look-ahead's heading, to its tightest day.
export function lookAheadTitle(through: string): string {
  return `Your cash through ${shortDate(through)}`;
}

// "Left through Dec 18".
export function lookAheadLeft(through: string): string {
  return `Left through ${shortDate(through)}`;
}

// Cash the pace never touches (Ben, Dec 6: "beyond your bill cushion" was
// unclear): "Your extra $258 stays as a cushion, not spending money".
export function extraCashNote(cents: number): string {
  return `Your extra ${dollarsDown(cents)} stays as a cushion, not spending money`;
}

// The detector names a payment sent by transfer "Recurring payment".
const GENERIC_FOUND = "Recurring payment";

// "Recurring payment and Spotify": the found bills by name, each name once
// (two transfers are "Recurring payment", never "Recurring payment and
// Recurring payment").
// "Rent and bills and Groceries": the need lines typed on This month.
export function typedNeedsLine(lines: readonly string[]): string {
  const words = lines.map((line, index) => (index === 0 ? line : line.toLowerCase()));
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

export function foundBillsLine(plan: SafeToSpendPlan): string | null {
  const names = [...new Set(plan.foundBills.map((bill) => bill.name))];
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const LONG_CADENCE_WORDS: Record<LongCadence, string> = {
  quarterly: "every 3 months",
  semiannual: "every 6 months",
  annual: "a year",
};

// The bills every few months by name, with what each is and how often:
// "Geico $600 a year and Spotify $36 every 6 months". Null when none.
export function longBillsLine(plan: SafeToSpendPlan): string | null {
  const names = plan.longBills.map((bill) => `${bill.name} ${moneyAmount(bill.amountCents)} ${LONG_CADENCE_WORDS[bill.cadence]}`);
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// A stream's row: "$1,000 twice a month". Weekly and every two weeks say how
// many paychecks a month are counted, since some months have more:
// "$500 every two weeks, counted 2 a month".
export function streamLine(stream: PlanStream): string {
  const line = `${moneyAmount(stream.amountCents)} ${CADENCE_WORDS[stream.cadence]}`;
  return stream.cadence === "weekly" || stream.cadence === "biweekly" ? `${line}, counted ${stream.paychecksPerMonth} a month` : line;
}

// "Left ÷ 30.4 days", "Left ÷ 35 days".
export function perDayLine(days: number): string {
  return `Left ÷ ${days} ${days === 1 ? "day" : "days"}`;
}

// "Keeping $650 for rent on Jan 1", or null when nothing is being kept. A
// short gap to payday says so, never the savings goal.
export function protectingLine(plan: SafeToSpendPlan): string | null {
  const kept = plan.protecting;
  if (kept === null) return null;
  switch (kept.kind) {
    case "cards":
      return PLAN_COPY.coveringCards;
    case "overdrawn":
      return PLAN_COPY.overdrawn;
    case "savings":
      return `Keeping ${moneyAmount(kept.amountCents)} for your savings goal`;
    case "undated":
      return `Keeping ${moneyAmount(kept.amountCents)} a month for ${BILL_COPY[kept.bill].label.toLowerCase()}`;
    case "found":
      return `Keeping ${moneyAmount(kept.amountCents)} for ${kept.name === GENERIC_FOUND ? "a payment" : kept.name} ${kept.date < plan.today ? "due" : "on"} ${shortDate(kept.date)}`;
    case "payday":
      return kept.date <= plan.today ? "Making your cash last until today’s pay comes in" : `Making your cash last until money comes in on ${shortDate(kept.date)}`;
    case "on_hand":
      return PLAN_COPY.onHand;
    default:
      // A bill already late is still owed: "Keeping $650 for rent due Dec 1".
      return `Keeping ${moneyAmount(kept.amountCents)} for ${BILL_COPY[kept.bill].label.toLowerCase()} ${kept.date < plan.today ? "due" : "on"} ${shortDate(kept.date)}`;
  }
}

// What the screen says about income when none is used: not found, or unknown.
// `asking`: a paycheck question is on the same screen.
export function incomeLine(plan: SafeToSpendPlan, asking = false): string {
  if (plan.incomeStatus === "read_failed") return PLAN_COPY.payUnread;
  if (plan.incomeStatus === "reading") return PLAN_COPY.payReading;
  return asking ? PLAN_COPY.answerBelow : PLAN_COPY.noPaycheck;
}

// A balance below $0, whatever limits the number: with bills over pay the
// pace is $0 and the look-ahead never names it, yet it is the first thing to say.
const overdrawn = (plan: SafeToSpendPlan) => plan.protecting?.kind === "overdrawn" || plan.cashCents < 0;
// The pace is $0 because bills and savings take all the pay, or all but under
// 30.4¢ a month (audit, Dec 6: 20¢ left said "From your pay" over $0).
const overIncome = (plan: SafeToSpendPlan) => plan.incomeFound && plan.paceDailyCents === 0;
// The least the student is sure of is $0 with nothing to pay (audit, Dec 8):
// the pace is $0 because the income is, not because bills are more than it.
const leastZero = (plan: SafeToSpendPlan) =>
  plan.leastMonthlyCents === 0 && plan.billsMonthlyCents + plan.foundBillsMonthlyCents + plan.longBillsMonthlyCents + plan.savingsMonthlyCents === 0;

// Under the number on Home and Your money: why it is what it is, in one line.
export function planHeadline(plan: SafeToSpendPlan, asking = false): string {
  if (overdrawn(plan)) return PLAN_COPY.overdrawn;
  if (plan.limitedBy === "no_income") return incomeLine(plan, asking);
  if (plan.limitedBy === "safety") return protectingLine(plan) ?? PLAN_COPY.fromPay;
  if (leastZero(plan)) return PLAN_COPY.leastZero;
  if (overIncome(plan) || plan.leftMonthlyCents <= 0) return PLAN_COPY.overIncome;
  // This month is priced at the pay found on the 1st (plan.ts, step 8): when
  // that pay did not cover the bills, the number is $0 even if today's pay
  // would (audit, Dec 8: simA, "From your pay" over $0).
  if (plan.dailyCents === 0 && plan.rollover?.paceDailyCents === 0 && plan.rollover.paceFrom === null) return PLAN_COPY.overIncome;
  // Spending over the pace never names a reason here (Ben, Dec 8): a $0 says
  // the month's spending money is used up, a lower number says nothing more.
  // The cushion is named, with its "i" (Dec 7).
  return usedUpHeadline(plan) ?? cushionLine(plan) ?? PLAN_COPY.fromPay;
}

// At most three short notes under How it adds up (ruthless brevity).
export function planNotes(plan: SafeToSpendPlan, asking = false): string[] {
  const notes: string[] = [];
  // With no income used, the number is $0 and the headline says why; an
  // overdrawn balance takes the headline, so the income line is a note.
  if (overdrawn(plan) && plan.limitedBy === "no_income") notes.push(incomeLine(plan, asking));
  // Overdrawn with bills over pay: the headline says the first, a note the second.
  if (overdrawn(plan) && overIncome(plan)) notes.push(leastZero(plan) ? PLAN_COPY.leastZero : PLAN_COPY.overIncome);
  // A paycheck on a schedule is counted low; the least the student is sure
  // of is their own number, so its note is Ben's line instead (Dec 7).
  if (plan.streams.length > 0) notes.push(PLAN_COPY.lowPay);
  else if (plan.leastMonthlyCents !== null) notes.push(PLAN_COPY.leastNote);
  // The cushion line, unless the headline already says it.
  const cushion = cushionLine(plan);
  if (cushion !== null && planHeadline(plan, asking) !== cushion) notes.push(cushion);
  // With a $0 pace no cash is spending money, so "extra" cash says nothing.
  if (plan.beyondCushionCents !== null && plan.beyondCushionCents >= BEYOND_CUSHION_MIN_CENTS && !overIncome(plan)) {
    notes.push(extraCashNote(plan.beyondCushionCents));
  }
  // Replaces "$X over pace this month" (Ben, Dec 7): the rollover already
  // takes overspending off the days left, so the line says what it did.
  const rolled = overIncome(plan) ? null : rolloverLine(plan);
  if (rolled && rolled !== planHeadline(plan, asking)) notes.push(rolled);
  return notes.slice(0, 3);
}

// Income that is honest about uncertainty (Dec 7, phase 3). Ruthless
// brevity: every screen line is here, and the question and its helper are
// Ben's words.
export const INCOME_COPY = {
  leastTitle: "What’s the least you’re sure you’ll make in a month?",
  leastExtra: "If you make more, it’s extra.",
  average: "Average a month",
  lowest: "Lowest month",
  leastLabel: "Least a month",
  // Home, with money in but no set payday and no answer yet.
  promptTitle: "No set payday?",
  promptBody: "Tell us the least you’re sure you’ll make in a month.",
  promptAction: "Answer",
  // The same card once the average falls below the saved answer (Dec 8).
  promptUpdate: "Update",
  confirmTitle: "Is this your paycheck?",
  frequencyTitle: "New job? How often are you paid?",
  yes: "Yes",
  no: "No",
} as const;

// Profile, "Paychecks you answered" (Dec 8): each answer about a payer, with
// Undo, so a No is never forever. Short on purpose.
export const ANSWERED_COPY = {
  title: "Paychecks you answered",
  none: "Nothing answered yet.",
  // A payer today's reading no longer shows (names are never stored).
  unknownPayer: "A payer not seen lately",
  yes: "Your paycheck",
  no: "Not your paycheck",
  undo: "Undo",
  undone: "Undone. We’ll ask again when we see it.",
} as const;

// What the student said, in a word or two: "Not your paycheck", "Every two weeks".
export function answeredLine(answer: "yes" | "no" | "weekly" | "biweekly" | "semimonthly" | "monthly" | "not_sure"): string {
  return answer === "yes" ? ANSWERED_COPY.yes : answer === "no" ? ANSWERED_COPY.no : FREQUENCY_LABELS[answer];
}

// How often a new job pays, as the student picks it.
export const FREQUENCY_LABELS: Record<"weekly" | "biweekly" | "semimonthly" | "monthly" | "not_sure", string> = {
  weekly: "Every week",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  monthly: "Once a month",
  not_sure: "Not sure",
};

// "Last 3 months", the months the average and lowest are over.
export function irregularMonthsLine(months: number): string {
  return months === 1 ? "Last month" : `Last ${months} months`;
}

// The helper when the answer is above the average (Ben, Dec 7: cap it there).
export function aboveAverageLine(averageCents: number): string {
  return `That’s more than your average. Enter ${moneyAmount(averageCents)} or less.`;
}

// What was saved, said where the question was, with focus on it (Dec 8):
// "Saved: Campus Cafe is your paycheck.", "Saved: Acme, every two weeks."
export function savedAnswerLine(name: string, answer: "yes" | "no" | "weekly" | "biweekly" | "semimonthly" | "monthly" | "not_sure"): string {
  if (answer === "yes") return `Saved: ${name} is your paycheck.`;
  if (answer === "no") return `Saved: ${name} is not your paycheck.`;
  if (answer === "not_sure") return `Saved: we’ll learn how often ${name} pays.`;
  return `Saved: ${name}, ${FREQUENCY_LABELS[answer].toLowerCase()}.`;
}

// "No set payday?" once the 3-month average is below the saved answer
// (Dec 8): the average is what counts until the student updates it.
export function averageBelowLine(averageCents: number): string {
  return `Your average is now ${moneyAmount(averageCents)} a month. Update the least you make?`;
}

// "Campus Cafe, $500 every two weeks" (Is this your paycheck?), or "Campus
// Cafe, $500 on Dec 4" (New job?).
export function paycheckLine(question: { kind: "confirm"; name: string; amountCents: number; cadence: PayCadence } | { kind: "frequency"; name: string; amountCents: number; date: string }): string {
  const amount = moneyAmount(question.amountCents);
  return question.kind === "confirm" ? `${question.name}, ${amount} ${CADENCE_WORDS[question.cadence]}` : `${question.name}, ${amount} on ${shortDate(question.date)}`;
}
