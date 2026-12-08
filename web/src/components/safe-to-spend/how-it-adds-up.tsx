"use client";

// Created with Claude Code (2026-12-04). How safe to spend adds up, one tap
// from the number wherever it shows (Home's card and Your money, Today). Ben,
// Dec 4: "This safe to spend thing is essentially a black box... There's no
// trust." His test account showed $700 left on This month and $0 a day here:
// This month is last month's money in and out, while this number starts from
// checking today and keeps back the card and every bill due in the next 30
// days (Yunho's diagnosis). So the working is shown, and shown open whenever
// the number is $0, so a $0 never looks broken.
//
// Every line is a field of the one sum computeSafeToSpend() returned for the
// number above it (lib/safe-to-spend/compute.ts), never worked out again
// here: cash − card − bills − set aside = left, and left ÷ 30, rounded down
// and never below $0, is the number a day.
import ChevronDown from "@gravity-ui/icons/ChevronDown";
import { useId, useState } from "react";

import { minusMoney, signedMoney } from "@/components/safe-to-spend/parts";
import { SENSITIVE } from "@/lib/analytics";
import { YOUR_MONEY_COPY } from "@/lib/budget/copy";
import { moneyAmount } from "@/lib/money";
import { BILL_COPY } from "@/lib/safe-to-spend/copy";
import { billCents, billTimesDue, type BillAnswer, type SafeToSpendSum } from "@/lib/safe-to-spend/compute";
import { cn } from "@/lib/utils";

// Which bills make up "Bills due in 30 days", by the sum's own billCents():
// "Rent twice and phone". Null when none.
export function dueBillsLine(bills: BillAnswer[], today: string): string | null {
  const names = bills
    .filter((answer) => billCents(answer, today) > 0)
    .map((answer) => {
      const label = BILL_COPY[answer.bill].label;
      return billTimesDue(answer, today) > 1 ? `${label} twice` : label;
    })
    .map((name, index) => (index === 0 ? name : name.toLowerCase()));
  if (names.length === 0) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// $0 is never "−$0".
const minus = (cents: number) => (cents === 0 ? moneyAmount(0) : minusMoney(cents));

// `bills` and `today` are the answers and the day the sum was worked out
// with, so the bills line can say which bills it is. `openAtZero` false is for
// Your money, Today, whose rows under the hero already show the working open.
export function HowItAddsUp({
  sum,
  cardCount,
  bills,
  today,
  openAtZero = true,
}: {
  sum: SafeToSpendSum;
  cardCount: number;
  bills: BillAnswer[];
  today: string;
  openAtZero?: boolean;
}) {
  const id = useId();
  // Open on arrival when the number is $0; the student can still close it.
  const [open, setOpen] = useState(openAtZero && sum.dailyCents === 0);
  const lines: { label: string; sub?: string | null; value: string }[] = [
    { label: YOUR_MONEY_COPY.cash, value: signedMoney(sum.cashCents) },
    { label: cardCount > 1 ? YOUR_MONEY_COPY.cards : YOUR_MONEY_COPY.card, value: minus(sum.cardCents) },
    { label: YOUR_MONEY_COPY.billsDue, sub: dueBillsLine(bills, today), value: minus(sum.billsCents) },
    { label: YOUR_MONEY_COPY.setAside, value: minus(sum.setAsideCents) },
  ];
  return (
    // Above Home's card link, so a tap here opens the working, not Your money.
    <div className="relative z-10 -mx-1 mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-body-s font-semibold text-white hover:text-light-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-off-white"
      >
        {YOUR_MONEY_COPY.howItAddsUp}
        <ChevronDown aria-hidden="true" width={16} height={16} className={cn("motion-safe:transition-transform motion-safe:duration-200", open && "rotate-180")} />
      </button>
      {/* Only drawn open, so the page reads each amount once while closed. */}
      <div id={id} hidden={!open} className="px-1 pb-1 motion-safe:animate-fade-in">
        {open ? (
        <ul aria-label={YOUR_MONEY_COPY.howItAddsUp} className="flex flex-col text-body-s leading-5">
          {lines.map((line) => (
            <li key={line.label} className="flex items-baseline justify-between gap-3 py-1">
              <span className="flex min-w-0 flex-col">
                <span>{line.label}</span>
                {line.sub ? <span className={cn(SENSITIVE, "text-[13px] leading-[18px] text-white/75")}>{line.sub}</span> : null}
              </span>
              <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{line.value}</span>
            </li>
          ))}
          <li className="mt-1 flex items-baseline justify-between gap-3 border-t border-white/25 pt-2 pb-1 font-semibold">
            <span className="min-w-0">{YOUR_MONEY_COPY.leftFor30}</span>
            <span className={cn(SENSITIVE, "shrink-0 tabular-nums")}>{signedMoney(sum.leftCents)}</span>
          </li>
          <li className="flex items-baseline justify-between gap-3 py-1">
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{YOUR_MONEY_COPY.safeToSpend}</span>
              <span className="text-[13px] leading-[18px] text-white/75">{sum.leftCents < 0 ? YOUR_MONEY_COPY.neverBelowZero : YOUR_MONEY_COPY.perDayLine}</span>
            </span>
            <span className={cn(SENSITIVE, "shrink-0 font-semibold text-light-blue tabular-nums")}>
              {moneyAmount(sum.dailyCents)}
              {" a day"}
            </span>
          </li>
        </ul>
        ) : null}
      </div>
    </div>
  );
}
