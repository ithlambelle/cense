import Bell from "@gravity-ui/icons/Bell";
import Link from "next/link";

import { LogOutButton } from "@/components/account/log-out-button";
import { CardArt } from "@/components/cards/card-art";
import { otherCardHref } from "@/components/home/home-view";
import { AppHeader } from "@/components/ui/app-header";
import { BottomNav } from "@/components/ui/bottom-nav";
import { LIST_ROW as ROW, ListRowChevron as Chevron, SectionHeading } from "@/components/ui/list-row";
import { STATUS_LABELS } from "@/lib/copy/applications";
import { SENSITIVE } from "@/lib/analytics";
import type { Application } from "@/lib/api/application";
import { cardRewards } from "@/lib/cards/rewards";
import { moneyAmount } from "@/lib/money";
import type { ProfileUpdates } from "@/lib/profile-updates";
import { QUIZ_RETAKE, quizProgress } from "@/lib/quiz/progress";
import type { ResultView } from "@/lib/results/compute";
import { fromAccount, quizPath, ROUTES, safeToSpendSetupPath, startPlanPath } from "@/lib/routes";
import { ANSWERED_COPY } from "@/lib/safe-to-spend/copy";
import { UI_VERSION } from "@/lib/ui-version";
import { cn } from "@/lib/utils";

// Profile (Flow F, F5, Figma 477:2797): Updates (count and the latest one),
// Your card, the Account rows, then Log out as a full-width outlined button
// with Switch account under it. Plain List rows, Divider style (371:3100).
// F5 draws one card. A student who tracks several sees each, as "Your cards",
// in Home's order: the first opens Home, which leads with it, and each other
// opens where Home's "Your other cards" sends it (not drawn: for design).
// Profile is a tab, so it shows the bottom bar and has no back arrow (Dec 2). Accounts opens the linked bank and shows only
// once one is linked (F5 note). Every screen opened from here has a back arrow
// that returns here (F6 decided).
export function AccountView({
  email,
  cards,
  waitingOnLetter = [],
  quizAnswered = 0,
  quizResult = "quiz_unfinished",
  updates = null,
  bankLinked = false,
}: {
  email: string | null;
  // Every tracked card, the one Home leads with first.
  cards: Application[];
  // The ids of denied cards still waiting on the issuer's letter.
  waitingOnLetter?: readonly string[];
  // How many quiz questions are answered, and what Results shows for them.
  quizAnswered?: number;
  quizResult?: ResultView["kind"];
  // The sent reminder emails as updates; null when they could not be read.
  updates?: ProfileUpdates | null;
  bankLinked?: boolean;
}) {
  const initial = email?.trim()[0]?.toUpperCase() ?? "?";
  const card = cards[0] ?? null;
  const profileTab = UI_VERSION.nav === "five-tab";
  // With no card tracked: the quiz in Home's words. Unfinished: Start or
  // Continue the quiz. Done: the result first ("See your match", or "See why"
  // when no card fits), and a retake second.
  const done = quizResult !== "quiz_unfinished";
  const quiz = { href: quizPath("account"), label: done ? QUIZ_RETAKE : quizProgress(quizAnswered).action };
  const result = { href: ROUTES.results, label: quizResult === "match" ? "See your match" : "See why" };
  const rows = [
    // With no card tracked the Your card section leads to the quiz or its
    // result, so this row is only for a student with a card (as on main).
    ...(card ? [done ? { href: ROUTES.results, label: "Card quiz results" } : quiz] : []),
    // No Cards row: Cards is its own tab (Ben, Dec 4).
    { href: fromAccount(ROUTES.addCard), label: "Add a card I already have" },
    ...(bankLinked ? [{ href: ROUTES.accounts, label: "Accounts" }, { href: ROUTES.countedAccounts, label: "Safe to spend" }] : []),
    // Who covers which bills and the set-aside, changed any time after Looks
    // right (Ben, Dec 4); the same questions as Accounts' "Change your answers".
    ...(bankLinked ? [{ href: safeToSpendSetupPath(1, true), label: "Budget answers" }] : []),
    // The student's goal and the plan it made, to see again and change any
    // time (Ben, Dec 5). Goals need a linked bank, like the plan's set-aside.
    // Opens Your plan, or Pick a goal when there is no goal yet.
    ...(bankLinked ? [{ href: startPlanPath(true), label: "Goal and plan" }] : []),
    // What the student said about payers, each with Undo (Dec 8: a No was forever).
    ...(bankLinked ? [{ href: ROUTES.answeredPaychecks, label: ANSWERED_COPY.title }] : []),
    { href: ROUTES.reminderSettings, label: "Reminder settings" },
    { href: ROUTES.privacy, label: "Security and privacy" },
  ];
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        {/* Profile is a tab, so it has no back arrow (Ben, Dec 2), and starts
            where the other tabs do (pt-8, as Cards and Calendar). The archived
            three-tab bar has no Profile tab, so a rollback keeps the arrow. */}
        {profileTab ? null : <AppHeader backHref={ROUTES.home} backLabel="Home" />}
        <main className={cn("stagger flex flex-1 flex-col gap-2 px-6 pb-6", profileTab ? "pt-8" : "pt-3")}>
          <div className="flex items-center gap-4">
            {/* Avatar, Profile, Large (371:3342). */}
            <div
              aria-hidden="true"
              className={`${SENSITIVE} flex size-16 shrink-0 items-center justify-center rounded-pill border-[1.5px] border-violet bg-light-blue/50 font-heading text-[24px] font-medium text-indigo-black`}
            >
              {initial}
            </div>
            <div className="flex min-w-0 flex-col">
              <h1 className="font-heading text-h5 font-medium text-navy">Your account</h1>
              {email ? <p className={`truncate text-body-s text-indigo-black/70 ${SENSITIVE}`}>{email}</p> : null}
            </div>
          </div>

          {updates?.latest ? <UpdatesSection updates={updates} /> : null}

          <section aria-labelledby="your-card" className="flex flex-col gap-2">
          <SectionHeading id="your-card">{cards.length > 1 ? "Your cards" : "Your card"}</SectionHeading>
          {card ? (
            <ul className="flex flex-col">
              {cards.map((tracked, index) => (
                <li key={tracked.id}>
                  <Link href={index === 0 ? ROUTES.home : otherCardHref(tracked, waitingOnLetter)} className={ROW}>
                    <CardArt src={tracked.cardId ? (cardRewards(tracked.cardId)?.image ?? null) : null} sizes="56px" className="w-14" />
                    <span className="flex min-w-0 flex-1 flex-col gap-[3px] leading-[normal]">
                      <span className="text-body-m leading-[normal] font-medium text-indigo-black">{tracked.cardName}</span>
                      <span className={cn("text-body-s leading-[normal] text-indigo-black/70", SENSITIVE)}>{cardLine(tracked)}</span>
                    </span>
                    <Chevron />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            // The way to a first card: the quiz, or its result once done.
            // Adding a card you already have is the Account row below.
            <div className="flex flex-col border-b border-off-white pt-3.5 pb-1">
              <p className="text-body-s text-indigo-black">No card tracked yet.</p>
              <div className="flex flex-wrap gap-x-5">
                {(done ? [result, quiz] : [quiz]).map((action) => (
                  <Link
                    key={action.href}
                    href={action.href}
                    className="min-h-11 content-center text-body-s text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {action.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
          </section>

          <SectionHeading id="account">Account</SectionHeading>
          <ul aria-labelledby="account" className="-mt-2 flex flex-col">
            {rows.map((row) => (
              <li key={row.label}>
                <Link href={row.href} className={ROW}>
                  <span className="min-w-0 flex-1 text-body-m leading-[normal] font-medium text-indigo-black">{row.label}</span>
                  <Chevron />
                </Link>
              </li>
            ))}
          </ul>

          <div className="h-4 shrink-0" />
          <LogOutButton />
        </main>
        {/* The archived three-tab bar had no Profile tab and was not on this screen. */}
        {UI_VERSION.nav === "five-tab" ? <BottomNav /> : null}
      </div>
    </div>
  );
}

// "$500 limit" for an approved card with a limit (477:2814), else its status.
function cardLine(card: Application): string {
  if (card.status === "approved" && card.creditLimitCents !== null) return `${moneyAmount(card.creditLimitCents)} limit`;
  return STATUS_LABELS[card.status];
}

// Updates heading (477:2807) with the new count and See all, and the latest
// Notification item (371:3411): unread is the off-white tile. Both open Updates.
function UpdatesSection({ updates }: { updates: ProfileUpdates }) {
  const latest = updates.latest!;
  const unread = updates.newCount > 0;
  return (
    <section aria-labelledby="updates" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <h2 id="updates" className="text-body-m font-semibold text-navy">
          Updates
        </h2>
        {unread ? <p className="text-[13px] leading-[18px] text-violet">{updates.newCount} new</p> : null}
        <Link
          href={ROUTES.updates}
          className="ml-auto text-body-s font-semibold text-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          See all
          <span className="sr-only"> updates</span>
        </Link>
      </div>
      <Link
        href={ROUTES.updates}
        className={cn(
          "flex items-start gap-3.5 rounded-button p-4 leading-[normal] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          unread ? "bg-off-white" : "border border-hairline bg-white",
        )}
      >
        <Bell aria-hidden="true" width={20} height={20} className="shrink-0 text-violet" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-[15px] font-semibold text-indigo-black">{latest.title}</span>
            <span className="shrink-0 text-[13px] text-indigo-black/70">{latest.when}</span>
          </span>
          <span className="text-body-s leading-[normal] text-indigo-black/70">{latest.body}</span>
        </span>
      </Link>
    </section>
  );
}
