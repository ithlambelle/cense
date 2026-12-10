"use client";

// Created with Claude Code (2026-12-09). The screen a card on Home opens
// (Flow 2 Combined, Figma D1 821:9043 and D2 821:9122; Ben, Dec 9): the first
// month as a constellation over the card, four boxes with the card's facts,
// then two tabs. Next steps: the three first-month steps, the same stars as
// Home. Card details: Rewards, Fees and rates, and Why it fits you, the card
// page's sections. Replaces the setup list (card-setup-list.tsx), which
// UI_VERSION.cardScreen "list" brings back.
//
// What differs from the frames, on purpose:
// - The first box is the card's balance from the linked bank, or when the
//   statement closes. The frame's statement balance is not read by Cense.
// - The spend limit box shows the limit without the spent-so-far bar:
//   spending on the card is not counted per card yet.
// - The third star stays "Choose your reminders", the step Home counts. The
//   frame's "Pay your first statement" is not a step in the app.

import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";

import { CardInfoSections, OwnCardSections } from "@/components/cards/card-detail-view";
import { RemoveCard } from "@/components/cards/remove-card";
import { Constellation, STAR } from "@/components/home/constellation";
import { BackLink } from "@/components/ui/app-header";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import type { ApplicationDetail } from "@/lib/api/application";
import type { Card } from "@/lib/cards/catalog";
import type { ReminderStatus } from "@/lib/home/state";
import type { CardRewards } from "@/lib/cards/rewards";
import { SENSITIVE } from "@/lib/analytics";
import { autopayOnPath, autopayStepsPath, cardPath, cardSetupPath, paymentRemindersPath, ROUTES, spendLimitPath } from "@/lib/routes";
import type { YearOneEstimate } from "@/lib/results/value";
import type { CardFit } from "@/lib/rules/fit-tier";
import { heroLine, litCount, type InfoBox } from "@/lib/setup/card-screen";
import type { SetupProgress } from "@/lib/setup/progress";
import { cn } from "@/lib/utils";

import { StarRow, UpNextRow } from "./setup-parts";

// The frame's loose stars around the hero (821:9060 to 821:9066): where they
// sit in the 390-wide hero, their size and color.
// The one beside the title is left out on a narrow phone, where it would
// touch the words.
const LOOSE_STARS: { left: string; top: number; size: number; color: string; turn: number; wide?: boolean }[] = [
  { left: "33%", top: 47, size: 12, color: "bg-amber", turn: 7 },
  { left: "42%", top: 60, size: 12, color: "bg-off-white/60", turn: -18 },
  { left: "63%", top: 24, size: 20, color: "bg-light-blue", turn: 26 },
  { left: "88%", top: 40, size: 12, color: "bg-off-white/60", turn: 12 },
  { left: "87%", top: 82, size: 12, color: "bg-off-white/60", turn: -24 },
  { left: "7%", top: 168, size: 16, color: "bg-light-blue", turn: 16, wide: true },
  { left: "91%", top: 227, size: 12, color: "bg-amber", turn: -8 },
];

export type CardScreenProps = {
  applicationId: string;
  // As the card is named everywhere ("Discover it Student Cash Back").
  cardName: string;
  brand: string | null;
  // The catalog card, for the Card details tab; null for a card added from
  // outside the catalog, whose tab shows what Cense holds about it instead.
  card: Card | null;
  // For a card outside the catalog: its dates, autopay and limit, and its reminders.
  detail?: ApplicationDetail | null;
  reminders?: ReminderStatus | null;
  rewards: CardRewards | null;
  estimate: YearOneEstimate | null;
  fit: CardFit | null;
  progress: SetupProgress;
  creditLimitCents: number | null;
  spendLimitCents: number | null;
  // The last four digits from the linked bank, when it is clearly this card.
  mask: string | null;
  boxes: InfoBox[];
  removable: boolean;
};

export function CardScreen(props: CardScreenProps) {
  const { applicationId, cardName, card, progress, mask, boxes, removable } = props;
  const [tab, setTab] = useState<"steps" | "details">("steps");
  const ids = useId();
  const lit = litCount(progress);
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        {/* Hero (821:9044): Deep navy, its edge fading into the page. */}
        <section aria-label="Your first month" className="relative z-10 flex flex-col items-center gap-3 overflow-clip bg-navy px-6 pt-8 pb-6 shadow-[0_10px_9px_5px_var(--color-navy)]">
          {LOOSE_STARS.map((star) => (
            <span
              key={`${star.left}-${star.top}`}
              aria-hidden="true"
              className={cn(STAR, "absolute", star.color, star.wide && "max-[359px]:hidden")}
              style={{ left: star.left, top: star.top, width: star.size, height: star.size, transform: `rotate(${star.turn}deg)` } as CSSProperties}
            />
          ))}
          <div className="flex h-12 w-full items-center">
            <BackLink href={ROUTES.home} label="Home" tone="light" />
          </div>
          <div className="-mt-2 -mb-3 w-full max-w-[299px]">
            <Constellation count={lit} layout="three" />
          </div>
          <h1 className="text-center font-heading text-[22px] leading-[normal] font-medium text-white">Your first month: {lit} of 3</h1>
          <p className="text-center text-body-s leading-[normal] text-white/70">{heroLine(progress)}</p>
          {/* Card hero (821:9051): Amethyst, 300 by 120, radius 16. */}
          <div className={cn(SENSITIVE, "flex h-[120px] w-full max-w-[300px] flex-col rounded-[16px] bg-violet px-[18px] pt-[18px] pb-4")}>
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 text-body-m leading-[normal] font-semibold text-white">{cardName}</p>
              <span className="shrink-0 rounded-pill bg-green px-2.5 py-1 text-caption leading-[normal] font-semibold text-navy">Active</span>
            </div>
            <span className="flex-1" />
            {mask ? <p className="text-body-s leading-[normal] font-medium text-white/70">•••• {mask}</p> : null}
          </div>
        </section>

        <main className="flex flex-1 flex-col gap-4 px-6 pt-10 pb-4">
          {/* Info boxes (821:9068): two rows of two, 10 apart. */}
          <ul aria-label="Your card" className={cn(SENSITIVE, "grid grid-cols-2 gap-2.5")}>
            {boxes.map((box) => (
              <li key={box.label} className="flex">
                <InfoTile box={box} />
              </li>
            ))}
          </ul>

          {/* Both tabs for every card (Ben, Dec 9): a card the student added
              by name gets what Cense holds about it under Card details. */}
          <div role="tablist" aria-label="Your card" className="flex gap-1 rounded-pill bg-off-white p-1">
            <TabButton id={`${ids}-steps`} selected={tab === "steps"} onSelect={() => setTab("steps")}>
              Next steps
            </TabButton>
            <TabButton id={`${ids}-details`} selected={tab === "details"} onSelect={() => setTab("details")}>
              Card details
            </TabButton>
          </div>

          {tab === "steps" ? (
            <div role="tabpanel" id={`${ids}-steps-panel`} aria-labelledby={`${ids}-steps`}>
              <NextSteps {...props} />
            </div>
          ) : (
            <div role="tabpanel" id={`${ids}-details-panel`} aria-labelledby={`${ids}-details`} className="flex flex-col gap-3">
              {card ? (
                <>
                  <CardInfoSections card={card} rewards={props.rewards} estimate={props.estimate} fit={props.fit} />
                  <Link
                    href={cardPath(card.id)}
                    className="inline-flex min-h-11 items-center self-start text-body-s font-semibold text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    See the card page
                  </Link>
                </>
              ) : (
                <>
                  {props.detail ? <OwnCardSections detail={props.detail} reminders={props.reminders ?? "not_set"} /> : null}
                  <p className="text-body-s text-indigo-black/70">We don’t have this card’s rewards and fees yet.</p>
                </>
              )}
            </div>
          )}

          {removable ? <RemoveCard applicationId={applicationId} cardName={cardName} signInNext={cardSetupPath(applicationId)} /> : null}
        </main>
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

// One box (821:9070): Off-white, radius 16, 14/12 padding; the label in
// Inter 12 at 70%, the value in Unbounded 20, a line under it in Inter 12.
// A box that opens where its fact is changed is a link.
function InfoTile({ box }: { box: InfoBox }) {
  const body = (
    <>
      <span className="text-caption leading-[normal] text-indigo-black/70">{box.label}</span>
      <span className="flex items-baseline gap-1">
        <span className="font-number text-[20px] leading-[normal] font-semibold text-navy">{box.value}</span>
        {box.unit ? <span className="text-[13px] leading-[normal] font-medium text-indigo-black/70">{box.unit}</span> : null}
      </span>
      {box.sub ? <span className="text-caption leading-[normal] text-indigo-black/70">{box.sub}</span> : null}
    </>
  );
  const tile = "flex w-full flex-col gap-1 rounded-[16px] bg-off-white px-3.5 py-3";
  return box.href ? (
    <Link href={box.href} className={cn(tile, "hover:bg-selected-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}>
      {body}
    </Link>
  ) : (
    <div className={tile}>{body}</div>
  );
}

// Segmented tabs (821:9088): an Off-white track, the open tab a Deep navy pill
// with white words, the other at 70%.
function TabButton({ id, selected, onSelect, children }: { id: string; selected: boolean; onSelect: () => void; children: string }) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={selected}
      aria-controls={`${id}-panel`}
      onClick={onSelect}
      className={cn(
        "flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-pill px-3 py-2.5 text-body-s font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        selected ? "bg-navy text-white" : "text-indigo-black/70 hover:text-indigo-black",
      )}
    >
      {children}
    </button>
  );
}

// The first month's three steps (821:9093) under the card's dates, as on the
// setup list: done steps quiet with a lit star. Autopay, which needs the
// issuer's steps, is Up next until it is on; the other rows open their screen
// whole, as on Home, so every step can be tapped by its name.
function NextSteps({ applicationId, brand, progress, creditLimitCents, spendLimitCents }: CardScreenProps) {
  const reminders = paymentRemindersPath(applicationId, "setup");
  const autopayTitle = brand ? `Turn on autopay at ${brand}` : "Turn on autopay";
  const limitHref = spendLimitPath(applicationId, creditLimitCents, undefined, undefined, spendLimitCents);
  return (
    <ul className="flex flex-col">
      {/* The card's dates first, as on the setup list: the reminders and the
          Due box need them. Not one of the three stars. */}
      <li>
        <StarRow title="Add your dates" subtitle="Statement and due day" done={progress.dates} href={reminders} />
      </li>
      <li>
        {/* Autopay is the first star, so until it is on it is Up next. */}
        {progress.autopay ? (
          <StarRow title={autopayTitle} subtitle="You said it is on" done href={autopayOnPath(applicationId)} />
        ) : (
          <UpNextRow
            title={autopayTitle}
            subtitle={brand ? `The steps and a link to ${brand}` : "The steps to follow"}
            action="See steps"
            href={autopayStepsPath(applicationId)}
          />
        )}
      </li>
      <li>
        <StarRow title="Set a spend limit" subtitle="A monthly limit to try" done={progress.spendLimit} href={limitHref} />
      </li>
      <li>
        <StarRow title="Choose your reminders" subtitle="One email before each date" done={progress.reminders} href={reminders} />
      </li>
    </ul>
  );
}
