// Created with Claude Code (2026-12-09). "Your cards" on the Cards tab: every
// card the student tracks, in one place. Three students expected to find all
// their cards together, the one they added themselves included (Hailey, Abhi,
// Nov 22 to 23), and a second card showed only as a small row on Home.
import Link from "next/link";

import { CardArt } from "@/components/cards/card-art";
import { LIST_ROW, ListRowChevron, ListRowText, SectionHeading } from "@/components/ui/list-row";
import { StatusPill } from "@/components/ui/status-pill";
import { SENSITIVE } from "@/lib/analytics";
import { cardRewards } from "@/lib/cards/rewards";
import { otherCardHref, STATUS_PILLS, type TrackedCards } from "@/lib/home/state";
import { ROUTES } from "@/lib/routes";

// The Cards frame (F6, Figma 1419:4270) does not draw this section, so it is
// built only from parts already in use: Profile's section heading (477:2809),
// the List row with card art (371:3206) the cards below use, and Home's
// status pill in the row's second line, so a long name is never cut short.
// For design to refine.
// `cards` come in Home's order. The first is the card Home leads with, so it
// opens Home; each other opens where Home's "Your other cards" sends it.
// Nothing is drawn with no tracked card.
export function YourCards({ cards, waitingOnLetter }: TrackedCards) {
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby="your-cards" className="flex flex-col gap-2">
      <SectionHeading id="your-cards">{cards.length > 1 ? "Your cards" : "Your card"}</SectionHeading>
      <ul className="flex flex-col">
        {cards.map((card, index) => (
          <li key={card.id}>
            <Link href={index === 0 ? ROUTES.home : otherCardHref(card, waitingOnLetter)} className={LIST_ROW}>
              <CardArt src={card.cardId ? (cardRewards(card.cardId)?.image ?? null) : null} sizes="56px" className="w-14" />
              <ListRowText
                title={card.cardName}
                subtitle={<StatusPill className={SENSITIVE}>{STATUS_PILLS[card.status]}</StatusPill>}
              />
              <ListRowChevron />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
