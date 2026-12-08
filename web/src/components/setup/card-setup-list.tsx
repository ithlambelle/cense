// Created with Claude Code (2026-11-08). I1, "Set up your <Card> card"
// (Figma Design Edits 477:1570, US-10): the card, its dates, then the three
// first-month steps as the same star list Home shows. Rows open the screen
// where that step is done; stars light as steps finish.

import Link from "next/link";

import { ButtonChevron, buttonVariants } from "@/components/ui/button";
import type { SetupProgress } from "@/lib/setup/progress";
import { CardArt } from "@/components/cards/card-art";
import { RemoveCard } from "@/components/cards/remove-card";
import { cardRewards } from "@/lib/cards/rewards";
import { autopayOnPath, autopayStepsPath, cardPath, cardSetupPath, paymentRemindersPath, ROUTES, spendLimitPath } from "@/lib/routes";

import { SetupHeading, SetupScreen, Spacer, StarRow, UpNextRow } from "./setup-parts";

export function CardSetupList({
  applicationId,
  cardName,
  brand,
  cardId = null,
  creditLimitCents,
  spendLimitCents = null,
  progress,
  removable = false,
}: {
  applicationId: string;
  cardName: string;
  // Opens the spend limit at the suggestion (S2) when known, else S1.
  creditLimitCents: number | null;
  // The saved spend limit, so "Set a spend limit" reopens on it.
  spendLimitCents?: number | null;
  // "Discover", or null for a card added from outside the catalog.
  brand: string | null;
  // The card's catalog id, for a link to its page (its status and Update
  // status); null for a card added from outside the catalog, which has none.
  cardId?: string | null;
  progress: SetupProgress;
  // A card the student added themselves, which they can remove from here.
  removable?: boolean;
}) {
  const reminders = paymentRemindersPath(applicationId, "setup");
  return (
    <SetupScreen back={{ href: ROUTES.home, label: "Home" }}>
      <SetupHeading>{brand ? `Set up your ${brand} card` : "Set up your card"}</SetupHeading>

      {/* List row, Card art (371:3206), no chevron: the card itself. */}
      <div className="flex w-full items-center gap-3 border-b border-off-white py-3.5">
        {/* The issuer's art, as on Home (Ben, Dec 4); a card from outside the catalog gets the plain card. */}
        <CardArt src={cardId ? (cardRewards(cardId)?.image ?? null) : null} sizes="56px" className="w-14" />
        <span className="flex min-w-0 flex-1 flex-col gap-[3px] leading-[normal]">
          <span className="text-body-m leading-[normal] font-medium text-indigo-black">{cardName}</span>
          <span className="text-body-s leading-[normal] text-indigo-black/70">Approved</span>
        </span>
        {/* Home's other cards open this list, so the card's own page (its
            status, Update status) stays one tap away. */}
        {cardId ? (
          <Link
            href={cardPath(cardId)}
            className="relative shrink-0 text-body-s font-medium text-violet underline underline-offset-2 after:absolute after:-inset-3 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
          >
            Card details
          </Link>
        ) : null}
      </div>

      <StarRow title="Add your dates" subtitle="Statement and due day" done={progress.dates} href={reminders} />

      {/* No count: "Three steps" sat over four rows with the dates row above
          it (persona walk, Nov 25). */}
      <h2 className="text-body-m font-semibold text-navy">Your steps</h2>

      <ul className="flex flex-col gap-4">
        <li>
          {progress.autopay ? (
            <StarRow title={brand ? `Turn on autopay at ${brand}` : "Turn on autopay"} subtitle="You said it is on" done href={autopayOnPath(applicationId)} />
          ) : (
            <UpNextRow
              title={brand ? `Turn on autopay at ${brand}` : "Turn on autopay"}
              subtitle={brand ? `The steps and a link to ${brand}` : "The steps to follow"}
              action="See steps"
              href={autopayStepsPath(applicationId)}
            />
          )}
        </li>
        <li>
          <StarRow
            title="Set a spend limit"
            subtitle="A monthly limit to try"
            done={progress.spendLimit}
            href={spendLimitPath(applicationId, creditLimitCents, undefined, undefined, spendLimitCents)}
          />
        </li>
        <li>
          <StarRow title="Choose your reminders" subtitle="One email before each date" done={progress.reminders} href={reminders} />
        </li>
      </ul>

      {removable ? <RemoveCard applicationId={applicationId} cardName={cardName} signInNext={cardSetupPath(applicationId)} /> : null}

      <Spacer />
      {progress.autopay ? (
        <Link href={ROUTES.home} className={buttonVariants()}>
          Back to Home
          <ButtonChevron />
        </Link>
      ) : (
        <Link href={autopayStepsPath(applicationId)} className={buttonVariants()}>
          Set up autopay
          <ButtonChevron />
        </Link>
      )}
    </SetupScreen>
  );
}
