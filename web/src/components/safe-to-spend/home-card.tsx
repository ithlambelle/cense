import Link from "next/link";
import type { ComponentProps } from "react";
import { BankUpdateNotice } from "./bank-update-notice";

import { TrackOnMount } from "@/components/analytics/track-on-mount";
import { PlanHeadline } from "@/components/safe-to-spend/bill-cushion-info";
import { HowItAddsUp } from "@/components/safe-to-spend/how-it-adds-up";
import { RefreshWhenStale } from "@/components/safe-to-spend/refresh-when-stale";
import { IncomeQuestion } from "@/components/safe-to-spend/income-question";
import { NoneCounted, QuietCard } from "@/components/safe-to-spend/parts";
import { UpdatedTime } from "@/components/safe-to-spend/updated-time";
import { MoneyHero } from "@/components/your-money/parts";
import { todayDate, type SafeToSpend } from "@/lib/api/safe-to-spend";
import { moneyAmount } from "@/lib/money";
import { ROUTES } from "@/lib/routes";
import { noneCounted } from "@/lib/safe-to-spend/compute";
import { SAFE_TO_SPEND_COPY } from "@/lib/safe-to-spend/copy";
import { safeToSpendState } from "@/lib/safe-to-spend/drop-off-events";

// The link under a broken bank's notice: 44px tall to tap.
const NAVY_LINK =
  "inline-flex min-h-11 items-center font-semibold text-white underline underline-offset-2 hover:text-light-blue focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-off-white";

// Safe to spend on Home (US-12). Linked and answered: the designers' navy
// hero as D1 draws it (Figma 709:1470), the same hero as Your money. Linked
// but not answered: a prompt to finish. Not linked: an invitation to try the
// preview, which says it is a sandbox bank when `sandbox` (PLAID_ENV sandbox).
// Nothing at all when safe to spend is off (no Plaid settings).
// `preview` false drops the Preview label from the invite and setup cards:
// Home's approval celebration never says "Preview" (Ben, 2026-11-08).
function SafeToSpendCard({
  safeToSpend,
  preview = true,
  sandbox = true,
}: {
  safeToSpend: SafeToSpend | null;
  preview?: boolean;
  sandbox?: boolean;
}) {
  if (safeToSpend === null) {
    return (
      <QuietCard
        title={SAFE_TO_SPEND_COPY.inviteTitle}
        body={sandbox ? SAFE_TO_SPEND_COPY.inviteBody : SAFE_TO_SPEND_COPY.inviteBodyLive}
        action={{ href: ROUTES.safeToSpendConnect, label: "Try it" }}
        preview={preview}
      />
    );
  }
  // A broken link shows what to do, never the last number as if current, the
  // way Your money's hero says it.
  if (safeToSpend.status !== "active") {
    const reconnect = safeToSpend.status === "reconnect_needed";
    return (
      <MoneyHero
        ariaLabel="Safe to spend"
        label="Safe to spend today:"
        // Its own block, so its lines are 28px apart, not the number's 44.
        amount={<span className="block pt-2 text-[20px] leading-7">{reconnect ? SAFE_TO_SPEND_COPY.reconnect : SAFE_TO_SPEND_COPY.relink}</span>}
        left={
          <Link href={ROUTES.accounts} className={NAVY_LINK}>
            {reconnect ? "Reconnect your bank" : "Connect again"}
          </Link>
        }
      />
    );
  }
  if (!safeToSpend.answered) {
    return (
      <>
      <BankUpdateNotice updatedAt={safeToSpend.bankUpdateAt} />
      <QuietCard
        title="Finish safe to spend"
        body="Penny reads your bank, then you see your number."
        action={{ href: ROUTES.safeToSpendReading, label: "Continue" }}
        preview={preview}
      />
      </>
    );
  }
  // The designers' hero, as D1 draws it (709:1470): the number in Unbounded
  // Bold 44, "For the next 30 days" and when the bank was last read. The whole
  // card opens Your money (D1 decided: tapping the card opens D2, no separate
  // button). No Preview label on the number (Ben, 2026-11-14); the invite and
  // setup cards keep it.
  return (
    <>
    <BankUpdateNotice updatedAt={safeToSpend.bankUpdateAt} />
    <MoneyHero
      ariaLabel="Safe to spend"
      label="Safe to spend today:"
      amount={moneyAmount(safeToSpend.dailyCents)}
      unit=" a day"
      // Nothing counted says so first; v2 says why the number is what it is;
      // today's model, its 30 days. A bill cushion line has its "i" (Ben, Dec 7).
      left={noneCounted(safeToSpend.accounts) ? <NoneCounted /> : safeToSpend.plan ? <PlanHeadline plan={safeToSpend.plan} asking={Boolean(safeToSpend.income?.paycheckQuestion)} place="home" /> : `For the next ${safeToSpend.days} days`}
      right={<UpdatedTime refreshedAt={safeToSpend.refreshedAt} />}
      link={{ href: ROUTES.safeToSpend, label: "Your money" }}
    >
      {/* The working behind the number, one tap away and open at $0. */}
      <HowItAddsUp
        sum={safeToSpend}
        cardCount={safeToSpend.accounts.filter((account) => account.kind === "card").length}
        bills={safeToSpend.bills}
        today={todayDate()}
        plan={safeToSpend.plan}
        asking={Boolean(safeToSpend.income?.paycheckQuestion)}
      />
      <RefreshWhenStale refreshedAt={safeToSpend.refreshedAt} />
    </MoneyHero>
    {/* One question about income at most (Dec 7): a new paycheck, or the
        least the student makes when no payday is set. */}
    {safeToSpend.income ? <IncomeQuestion income={safeToSpend.income} place="home" /> : null}
    </>
  );
}

// The card above, and what it shows counted once (safe_to_spend_viewed, Dec
// 9): which of its states, never the number. Keyed by the state, so a card
// that changes while Home is open (a background read finds the bank needs a
// new sign-in) is counted again, and a re-render is not.
export function SafeToSpendHome(props: ComponentProps<typeof SafeToSpendCard>) {
  const state = safeToSpendState(props.safeToSpend);
  return (
    <>
      <TrackOnMount key={state} event="safe_to_spend_viewed" props={{ state }} />
      <SafeToSpendCard {...props} />
    </>
  );
}
