"use client";

// Created with Claude Code (2026-12-07). What a bill cushion is, one tap from
// the line that names it. Ben, Dec 7: "student won't understand what this
// cushion means. Education must be built in." So the line says why in plain
// words ("..., so bills never wait on payday"), and a small "i" beside it
// opens three short lines: what it is, how it is built, why (cushionExplainer,
// lib/safe-to-spend/copy.ts, every amount a field of the plan).
//
// The explainer is the app's bottom sheet (components/ui/sheet.tsx, as This
// month's line transactions and the hand-off sheets use it), not a new
// tooltip: Base UI's Dialog traps focus, closes on Escape, a tap outside or
// its Close button, and gives focus back to the "i" that opened it, by tap
// too (finalFocus: iOS Safari does not focus a tapped button).
import CircleInfo from "@gravity-ui/icons/CircleInfo";
import { useRef, useState, type ReactNode } from "react";

import { Sheet } from "@/components/ui/sheet";
import { SENSITIVE, track } from "@/lib/analytics";
import type { CushionInfoPlace } from "@/lib/analytics-catalog";
import { CUSHION_INFO_TITLE, cushionExplainer, cushionLine, planHeadline } from "@/lib/safe-to-spend/copy";
import type { SafeToSpendPlan } from "@/lib/safe-to-spend/plan";
import { cn } from "@/lib/utils";

// The "i" and its sheet, or nothing when the plan builds no cushion. The
// button is 44px to tap but drawn 16px, pulled into the line around it so it
// never makes the line taller; above Home's card link (relative z-10), so a
// tap opens the explainer, not Your money. Each open is counted, with where
// (Ben, Dec 8): whether students look is what tells design if the line alone
// is enough.
export function BillCushionInfo({ plan, place }: { plan: SafeToSpendPlan; place: CushionInfoPlace }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const lines = cushionExplainer(plan);
  if (lines === null) return null;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={CUSHION_INFO_TITLE}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          track("bill_cushion_info_viewed", { place });
        }}
        className="relative z-10 -my-3.5 -mr-3.5 -ml-2.5 inline-flex size-11 items-center justify-center rounded-pill align-middle text-white hover:text-light-blue focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-off-white"
      >
        <CircleInfo aria-hidden="true" width={16} height={16} />
      </button>
      <Sheet open={open} onOpenChange={setOpen} finalFocus={button} title={CUSHION_INFO_TITLE} titleClassName="text-h4 font-semibold">
        {/* The student's own amounts: masked in session replay. */}
        <ul className={cn(SENSITIVE, "flex list-disc flex-col gap-2 pl-5 text-body-m text-indigo-black")}>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

// A line from the plan, with the "i" after it when it is the cushion line.
export function WithCushionInfo({ plan, text, place }: { plan: SafeToSpendPlan; text: string; place: CushionInfoPlace }): ReactNode {
  if (text !== cushionLine(plan)) return text;
  return (
    <>
      {text}{" "}
      <BillCushionInfo plan={plan} place={place} />
    </>
  );
}

// Under the number on Home and Your money, Today: planHeadline, with the "i"
// when the cushion is what it says.
export function PlanHeadline({ plan, asking = false, place }: { plan: SafeToSpendPlan; asking?: boolean; place: CushionInfoPlace }) {
  return <WithCushionInfo plan={plan} text={planHeadline(plan, asking)} place={place} />;
}
