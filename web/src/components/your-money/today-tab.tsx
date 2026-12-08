"use client";

// Created with Claude Code (2026-11-13). Your money, Today (Figma D2,
// 709:1520): how the daily number adds up. Rows from the bank are read only;
// rows the student typed (their bills and the savings goal) are edited right on
// the page and saved as the same answers Change your answers saves
// (PUT /safe-to-spend/answers). Disconnect lives on Accounts (E4), not here.
import Link from "next/link";
import { BankUpdateNotice } from "@/components/safe-to-spend/bank-update-notice";
import { PlanHeadline } from "@/components/safe-to-spend/bill-cushion-info";
import { IncomeQuestion } from "@/components/safe-to-spend/income-question";
import { HowItAddsUp } from "@/components/safe-to-spend/how-it-adds-up";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { minusMoney, NoneCounted, signedMoney } from "@/components/safe-to-spend/parts";
import { updatedLabel } from "@/components/safe-to-spend/updated-time";
import { Button } from "@/components/ui/button";
import { ErrorMessage } from "@/components/ui/error-message";
import { amountInput, EditRow, GroupHeading, MoneyHero, MoneyTabs, ReadRow, TotalRow, type SavedAnswers, type SharedAnswers } from "@/components/your-money/parts";
import { track } from "@/lib/analytics";
import { parseAmount, refreshBank, saveSafeToSpendAnswers, type SafeToSpendData } from "@/lib/api-client/safe-to-spend";
import { cardNameLine, cardsTotalLine, ordinalDay, YOUR_MONEY_COPY } from "@/lib/budget/copy";
import { moneyAmount } from "@/lib/money";
import { ROUTES, signInPath } from "@/lib/routes";
import { BILL_COPY, foundBillsLine, PLAN_COPY, SAFE_TO_SPEND_COPY } from "@/lib/safe-to-spend/copy";
import { billTimesDue, computeSafeToSpend, noneCounted, type Bill, type BillAnswer } from "@/lib/safe-to-spend/compute";
import { useIsMounted } from "@/lib/use-is-mounted";
import { useNow } from "@/lib/use-now";

const SET_ASIDE = "set_aside";
type FieldKey = Bill | typeof SET_ASIDE;

// The bills the student pays some of: the rows "From you" shows.
function paidBills(bills: BillAnswer[]): BillAnswer[] {
  return bills.filter((answer) => answer.coveredBy === "me" || answer.coveredBy === "split");
}

// "Due the 15th" (709:1551, without "You cover it", Ben, Nov 14), and
// "Your share · due the 15th" for a split bill. The row shows one month's
// amount, so a bill the sum counts twice or not at all says so. A bill with no
// due day (tuition) has no line, or just "Your share".
// `v2`: safe to spend v2 reads each bill on its own date, so no 30-day note.
function billLine(answer: BillAnswer, today: string, v2 = false): string | null {
  const share = answer.coveredBy === "split" ? "Your share" : null;
  if (answer.dueDay === null) return answer.bill === "groceries" || answer.bill === "car"
    ? (share ? `${share} · through the month` : "Through the month") : share;
  // Groceries have no due day: Penny's reading keeps them reserved all month
  // with day 31 (lib/safe-to-spend/infer.ts), which is not a date to show.
  if (answer.bill === "groceries" && answer.dueDay === 31) return share ? `${share} · through the month` : "Through the month";
  const day = ordinalDay(answer.dueDay);
  const times = v2 ? 1 : billTimesDue(answer, today);
  const note = times === 0 ? ", after these 30 days" : times > 1 ? ", twice in these 30 days" : "";
  return share ? `${share} · due ${day}${note}` : `Due ${day}${note}`;
}

// A field's saved number, as cents.
function savedCents(answers: SavedAnswers, key: FieldKey): number {
  return key === SET_ASIDE ? answers.setAsideCents : (answers.bills.find((answer) => answer.bill === key)?.monthlyCents ?? 0);
}

type Edits = Partial<Record<FieldKey, string>>;

// `shared` holds the bills and savings goal for both tabs (YourMoneyView), so
// a save finished after the student switched tabs is never lost.
export function TodayTab({ data, today, shared, hasGoal = false }: { data: SafeToSpendData; today: string; shared: SharedAnswers; hasGoal?: boolean }) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const now = useNow();
  const bills = shared.answers.bills;
  // Only what the student typed is kept here; every other field shows the
  // saved number, so a save on This month that lands after the student
  // switched to this tab shows here too (CI, Dec 3).
  const [edits, setEdits] = useState<Edits>({});
  const shown = (key: FieldKey) => edits[key] ?? amountInput(savedCents(shared.answers, key));
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [saving, setSaving] = useState<FieldKey | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    track("your_money_viewed", { tab: "today" });
  }, []);

  // What the student typed in a field, as cents: empty is $0, anything else
  // not an amount is null, and so is a field they have not typed in.
  const typedIn = (from: Edits, key: FieldKey): number | null => {
    const text = from[key];
    if (text === undefined) return null;
    return text.trim() === "" ? 0 : parseAmount(text);
  };

  // The answers with what is typed over `saved`, a field that is not an
  // amount, or not typed in, keeping its saved number.
  const answersFrom = (from: Edits, saved: (key: FieldKey) => number): SavedAnswers => ({
    bills: shared.latest().bills.map((answer) =>
      answer.coveredBy === "me" || answer.coveredBy === "split" ? { ...answer, monthlyCents: typedIn(from, answer.bill) ?? saved(answer.bill) } : answer,
    ),
    setAsideCents: typedIn(from, SET_ASIDE) ?? saved(SET_ASIDE),
  });
  // The saved number, from the copy both tabs share.
  const savedIn = (key: FieldKey): number => savedCents(shared.latest(), key);
  // The sum as the student types.
  const current = answersFrom(edits, savedIn);
  const sum = computeSafeToSpend({ accounts: data.accounts, ...current, today });
  // Safe to spend v2 (SAFE_TO_SPEND_MODEL=v2): the server's plan is the
  // number and every amount around it. It is worked out again on the server
  // after each save, so a typed amount shows in it once saved.
  const plan = data.plan;
  // The total under From you, and the number beside it.
  const total = plan ? { label: PLAN_COPY.leftEachMonth, cents: plan.leftMonthlyCents } : { label: `Left for ${sum.days} days`, cents: sum.leftCents };
  const cardCents = plan ? plan.cardCents : sum.cardCents;
  const dailyCents = plan ? plan.dailyCents : sum.dailyCents;
  // Beside the total: the total spread over a month. With v2 that is the
  // plan's daily amount (How it adds up: "Left ÷ 30.4 days"), not today's
  // number, which also counts this month's rollover and look-ahead (Dec 8
  // audit: "Left each month · $4.06 a day" beside $95.96, which is $3.15 a day).
  const totalDailyCents = plan ? plan.paceDailyCents : sum.dailyCents;

  // Saves run one after another in the page's queue, each with the fields as
  // they are when it runs, so a quick second edit is never dropped or
  // overwritten by the first.
  const latest = useRef(edits);

  function setValue(key: FieldKey, value: string) {
    latest.current = { ...latest.current, [key]: value };
    setEdits(latest.current);
  }

  function commit(key: FieldKey) {
    // Nothing typed in this field: nothing to save.
    if (latest.current[key] === undefined) return;
    if (typedIn(latest.current, key) === null) {
      setErrors((current) => ({ ...current, [key]: YOUR_MONEY_COPY.invalidAmount }));
      return;
    }
    setErrors((current) => ({ ...current, [key]: undefined }));
    void shared.enqueue(() => save(key));
  }

  async function save(key: FieldKey) {
    const from = latest.current;
    const cents = typedIn(from, key);
    if (cents === null || cents === savedIn(key)) return;
    setSaving(key);
    const answers = answersFrom(from, savedIn);
    const result = await saveSafeToSpendAnswers(answers);
    // Recorded and refreshed even if the student has switched tabs meanwhile.
    if (result.kind === "ok") {
      shared.saved(answers);
      track("money_amount_saved", { tab: "today", line: key === SET_ASIDE ? "set_aside" : "bill" });
      router.refresh();
    }
    if (!isMounted()) return;
    setSaving(null);
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.safeToSpend));
    if (result.kind === "failed") {
      setErrors((current) => ({ ...current, [key]: result.message }));
      return;
    }
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    const result = await refreshBank();
    if (!isMounted()) return;
    setRefreshing(false);
    if (result.kind === "signed-out") return router.replace(signInPath(ROUTES.safeToSpend));
    if (result.kind === "ok" || result.code === "reconnect_needed" || result.code === "relink_needed") return router.refresh();
    setRefreshError(result.message);
  }

  const broken = data.status !== "active";
  // Which card the balance is, or that it is the total of several.
  const cards = data.accounts.filter((account) => account.kind === "card");
  const cardSub = cards.length === 1 ? cardNameLine(cards[0].name, cards[0].mask) : cards.length > 1 ? cardsTotalLine(cards.length) : null;
  const time = (options: Intl.DateTimeFormatOptions) =>
    now && data.refreshedAt ? new Date(data.refreshedAt).toLocaleString("en-US", options) : "";
  const field = (key: FieldKey, label: string, sub: ReactNode, fieldLabel: string) => (
    <EditRow
      key={key}
      id={`your-money-${key}`}
      label={label}
      sub={sub}
      fieldLabel={fieldLabel}
      value={shown(key)}
      invalid={errors[key] !== undefined}
      error={errors[key]}
      pending={saving === key}
      onChange={(value) => {
        setValue(key, value);
        if (errors[key] && (value.trim() === "" || parseAmount(value) !== null)) setErrors((current) => ({ ...current, [key]: undefined }));
      }}
      onCommit={() => commit(key)}
    />
  );

  return (
    <>
      {broken ? null : <BankUpdateNotice updatedAt={data.bankUpdateAt} />}
      <MoneyHero
        label={YOUR_MONEY_COPY.todayLabel}
        amount={broken ? <span className="text-[20px] leading-7">{data.status === "reconnect_needed" ? SAFE_TO_SPEND_COPY.reconnect : SAFE_TO_SPEND_COPY.relink}</span> : moneyAmount(dailyCents)}
        unit={broken ? undefined : " a day"}
        left={broken ? <Link href={ROUTES.accounts} className="font-semibold underline underline-offset-2 hover:text-light-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-off-white">{data.status === "reconnect_needed" ? "Reconnect your bank" : "Connect again"}</Link> : noneCounted(data.accounts) ? <NoneCounted /> : plan ? <PlanHeadline plan={plan} asking={Boolean(data.income?.paycheckQuestion)} place="your_money" /> : `For the next ${sum.days} days`}
        // Home's label: the time when read today, the day when not.
        right={broken ? null : <span suppressHydrationWarning>{now && data.refreshedAt ? updatedLabel(data.refreshedAt, now) : ""}</span>}
      >
        {/* The same sum as the number, as the student types. Closed at $0
            too: the rows below already show the working open. */}
        {broken ? null : <HowItAddsUp sum={sum} cardCount={cards.length} bills={current.bills} today={today} openAtZero={false} plan={plan} asking={Boolean(data.income?.paycheckQuestion)} />}
      </MoneyHero>
      {/* One question about income at most (Dec 7), as on Home; above the
          tabs, never between them and their content (design review, Dec 8). */}
      {!broken && data.income ? <IncomeQuestion income={data.income} place="your_money" /> : null}
      <MoneyTabs active="today" />

      <section aria-labelledby="from-bank" className="flex flex-col gap-2">
        <GroupHeading id="from-bank">{YOUR_MONEY_COPY.fromBank}</GroupHeading>
        {broken ? <p className="text-body-s text-indigo-black/70">{SAFE_TO_SPEND_COPY.lastNumbers}</p> : null}
        <ul aria-labelledby="from-bank" className="flex flex-col">
          {/* Overdrawn reads "−$111.58", with a true minus sign. */}
          <ReadRow label={YOUR_MONEY_COPY.cash} value={signedMoney(plan ? plan.cashCents : sum.cashCents)} />
          {/* $0 owed is "$0", never "−$0" (walk, Dec 4: no card left after a disconnect). */}
          <ReadRow label={cards.length === 1 ? YOUR_MONEY_COPY.card : YOUR_MONEY_COPY.cards} sub={cardSub} value={cardCents === 0 ? moneyAmount(0) : minusMoney(cardCents)} />
          {plan && plan.foundBills.length > 0 ? (
            <ReadRow label={PLAN_COPY.foundBills} sub={foundBillsLine(plan)} value={minusMoney(plan.foundBillsMonthlyCents)} />
          ) : null}
        </ul>
      </section>

      <section aria-labelledby="from-you" className="flex flex-col gap-2">
        <GroupHeading id="from-you">{YOUR_MONEY_COPY.fromYou}</GroupHeading>
        <ul aria-labelledby="from-you" className="flex flex-col">
          {paidBills(bills).map((answer) =>
            field(answer.bill, BILL_COPY[answer.bill].label, billLine(answer, today, plan !== undefined), `${BILL_COPY[answer.bill].label} each month`),
          )}
          {field(
            SET_ASIDE,
            YOUR_MONEY_COPY.setAside,
            // The way back to the goal behind the set-aside (Pick a goal).
            <Link href={ROUTES.startGoal} className="font-semibold text-violet underline underline-offset-2 hover:text-violet-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {hasGoal ? YOUR_MONEY_COPY.changeGoal : YOUR_MONEY_COPY.setGoal}
            </Link>,
            YOUR_MONEY_COPY.setAside,
          )}
          {/* No line break inside "$4.33 a day" at 320. */}
          <TotalRow label={totalDailyCents === null ? total.label : `${total.label} · ${moneyAmount(totalDailyCents)}\u00a0a\u00a0day`} value={signedMoney(total.cents)} />
        </ul>
        {!plan && sum.leftCents < 0 ? <p className="text-body-s text-indigo-black">Cards, bills and your savings goal are more than your everyday cash.</p> : null}
      </section>

      {refreshError ? <ErrorMessage>{refreshError}</ErrorMessage> : null}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[13px] leading-[18px] text-indigo-black/70" suppressHydrationWarning>
          {time({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) &&
            `Updated ${time({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
        </p>
        <Button type="button" variant="secondary" className="h-9 w-auto px-3" pending={refreshing} onClick={refresh}>
          Refresh
        </Button>
      </div>
    </>
  );
}
