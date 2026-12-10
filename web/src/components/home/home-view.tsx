import Bell from "@gravity-ui/icons/Bell";
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import CircleCheck from "@gravity-ui/icons/CircleCheck";
import CircleInfo from "@gravity-ui/icons/CircleInfo";
import Comment from "@gravity-ui/icons/Comment";
import Hourglass from "@gravity-ui/icons/Hourglass";
import Image from "next/image";
import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { CardArt } from "@/components/cards/card-art";
import { ApprovalHeading, ApprovedCard, StarConfetti } from "@/components/home/approved-card";
import { ComingUp } from "@/components/home/coming-up";
import { DeniedCard } from "@/components/home/denied-card";
import { NextStepCard } from "@/components/home/next-step-card";
import { ReminderArrival } from "@/components/home/reminder-arrival";
import { Greeting } from "@/components/home/greeting";
import { UpdatedLine } from "@/components/home/updated-line";
import { MascotStill } from "@/components/mascot/mascot";
import { SafeToSpendHome } from "@/components/safe-to-spend/home-card";
import { BottomNav, NAV_LAYER } from "@/components/ui/bottom-nav";
import { ButtonChevron, buttonVariants } from "@/components/ui/button";
import { FitSignal } from "@/components/ui/fit-signal";
import { StatusPill } from "@/components/ui/status-pill";
import { findCard } from "@/lib/cards/catalog";
import { cardRewards } from "@/lib/cards/rewards";
import { cardDisplayName, cardTypeLabel, NO_CARD_FALLBACK, RESULT_HEADLINES } from "@/lib/copy/results";
import { SENSITIVE } from "@/lib/analytics";
import type { Application } from "@/lib/api/application";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import type { ComingUpRow } from "@/lib/home/coming-up";
import { BANK_CARD_COPY } from "@/lib/home/copy";
import type { NextStep as PriorityStep } from "@/lib/home/next-step";
import { ALL_REMINDERS_ON, celebrating, nextStatementLabel, paymentReminderOn, type CardDetail, type HomeState, type StarSettings } from "@/lib/home/state";
import { moneyAmount } from "@/lib/money";
import { quizProgress } from "@/lib/quiz/progress";
import { QUIZ_STEP_COUNT } from "@/lib/quiz/spending";
import { applicationPath, cardPath, cardSetupPath, deniedPath, ROUTES, type ReminderKind } from "@/lib/routes";
import { SAFE_TO_SPEND_COPY } from "@/lib/safe-to-spend/copy";
import { UI_VERSION } from "@/lib/ui-version";
import { cn } from "@/lib/utils";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

// Home for MVP1 (Ben, 2026-10-16): card status and the next step. The approved
// card follows Flow 1 (approved-card.tsx) and the denied card Flow 2
// (denied-card.tsx); the other states reuse the parts of "Home · rejected
// card" (Figma 224:2675) and are proposed to design.
// `initial` is the student's initial for the profile circle. `detail` is the
// leading card's denial reason and autopay, read on the server with it.
// `reminderSettings` are the student's (the reminder star needs them).
// `fromReminder` is the kind of reminder email whose button opened Home.
// `celebrateId` is the card Mark result just approved (?celebrate=),
// celebrated once. `sampleStars` is for the dev gallery only: the approved or
// denied card shows these stars and never calls the API (its sample card does
// not exist there). `safeToSpend` is the student's bank link (null: none yet,
// so Home invites them); left out when safe to spend is off or they cannot
// link one. `bankSandbox` is true on Plaid's test banks, which the invitation
// says. `bankCannotLink`: no bank and none can be linked yet (production):
// "none" outside the pilot, where linking is coming to more students, and
// "full" for a pilot student with no room left, who needs a new spot from the
// team. One quiet line under the next step says which, with no button. `comingUp` is Coming up's
// rows (D1): the dates ahead, shown under the card module when there are any.
// `today` is the student's calendar date (YYYY-MM-DD), for when a set-up
// card's next statement closes; null when it could not be read.
// `waitingOnLetter` are the ids of denied cards still waiting on the issuer's
// letter: among "Your other cards" they open the denial options, every other
// denied card its plan.
// `nextStep` is the one next step from the priority rules, right under safe
// to spend; null leaves it out. It stands in for what it repeats: the bank
// invite (Link your bank), the "Finish safe to spend" prompt (Check your
// budget before the bank is read) and the quiz prompt (Find a card that fits).
export function HomeView({
  state,
  initial,
  detail = null,
  otherDetails = {},
  reminderSettings = ALL_REMINDERS_ON,
  celebrateId = null,
  fromReminder = null,
  nextStep = null,
  sampleStars,
  safeToSpend,
  bankSandbox = true,
  bankCannotLink = null,
  comingUp = [],
  today = null,
  waitingOnLetter = [],
}: {
  state: HomeState;
  initial: string;
  detail?: CardDetail | null;
  // Every other approved card's dates, autopay and limit, by id: each gets
  // its full module on Home, not a one-line row (Ben, Dec 10; Abhi's walk:
  // adding a second card shrank it to a line, and what it showed was lost).
  otherDetails?: Readonly<Record<string, CardDetail>>;
  reminderSettings?: StarSettings;
  celebrateId?: string | null;
  fromReminder?: ReminderKind | null;
  nextStep?: PriorityStep | null;
  sampleStars?: number;
  safeToSpend?: SafeToSpend | null;
  bankSandbox?: boolean;
  bankCannotLink?: "none" | "full" | null;
  comingUp?: ComingUpRow[];
  today?: string | null;
  waitingOnLetter?: readonly string[];
}) {
  const celebrate = celebrating(state, celebrateId);
  const repeatsMoneyCard = nextStep?.id === "link_bank" || (nextStep?.id === "check_budget" && safeToSpend?.answered === false);
  const money = safeToSpend !== undefined && !repeatsMoneyCard ? <SafeToSpendHome safeToSpend={safeToSpend} preview={!celebrate} sandbox={bankSandbox} /> : null;
  // D1 (709:1465): with a number on the card, Coming up sits right under it,
  // before the next step and the card module (Ben, Dec 9). With no number
  // (no bank, setup not finished, or the link broken) its rows are only the
  // card's dates, so they stay under the card they belong to.
  const numberShown = money !== null && safeToSpend?.status === "active" && safeToSpend.answered;
  const comingUpList = <ComingUp rows={comingUp} />;
  const profileTab = UI_VERSION.nav === "five-tab";
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      {/* No overflow clip on this column: Safari clips a fixed child to it, so
          the bottom bar stopped at the column's 390px on wider phones (Ben,
          2026-11-09). Home's content is clipped by its main instead. */}
      <div className="relative flex w-full max-w-phone flex-col">
        <header className={cn("box-content flex h-11 items-center px-6 pt-[42px] pb-0.5", profileTab ? "justify-end" : "justify-between")}>
          {/* Profile is a tab in the bottom bar, so the avatar that also opened it
              is gone (Katie and Ben, Dec 2: one way in, less confusion). The
              archived three-tab bar has no Profile tab, so a rollback keeps it. */}
          {profileTab ? null : (
            <Link
              href={ROUTES.settings}
              aria-label="Profile"
              className="flex size-11 items-center justify-center rounded-pill border border-track bg-off-white font-heading text-[17px] font-medium text-navy transition-colors hover:bg-selected-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Image src="/mascot/astro-pig/avatar.png" alt={initial} width={40} height={40} className="rounded-input" />
            </Link>
          )}
          {/* The bell from the Greeting header (Figma 273:2216) opens Updates (US-08). */}
          <Link
            href={ROUTES.updates}
            aria-label="Updates"
            className="flex size-11 items-center justify-center rounded-pill text-navy transition-colors hover:bg-off-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Bell aria-hidden="true" width={22} height={22} />
          </Link>
        </header>
        <main className="stagger flex flex-1 flex-col gap-[18px] overflow-x-clip px-6 pt-4 pb-6">
          {/* Safe to spend sits right under the greeting, above the card
              module (Ben, Nov 15; design's Home/Today, Figma 222:2211), and
              Coming up right under the number (D1, Dec 9). */}
          <HomeContent
            state={state}
            detail={detail}
            otherDetails={otherDetails}
            reminderSettings={reminderSettings}
            celebrate={celebrate}
            sampleStars={sampleStars}
            today={today}
            waitingOnLetter={waitingOnLetter}
            top={
              <>
                {money}
                {numberShown ? comingUpList : null}
                {nextStep ? <NextStepCard step={nextStep} /> : null}
                {bankCannotLink ? (
                  <p className="text-body-s text-indigo-black/70">
                    {bankCannotLink === "full" ? SAFE_TO_SPEND_COPY.linkFull : SAFE_TO_SPEND_COPY.linkSoon}
                  </p>
                ) : null}
              </>
            }
            ahead={numberShown ? null : comingUpList}
            quizPrompt={nextStep?.id !== "find_a_card"}
            bankCard={safeToSpend?.accounts.some((account) => account.kind === "card") ?? false}
          />
        </main>
        {celebrate ? <StarConfetti /> : null}
        {fromReminder ? <ReminderArrival kind={fromReminder} /> : null}
        <div className={NAV_LAYER}>
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

function HomeContent({
  state,
  detail,
  otherDetails,
  reminderSettings,
  celebrate,
  sampleStars,
  today,
  waitingOnLetter,
  top,
  ahead,
  quizPrompt,
  bankCard,
}: {
  state: HomeState;
  detail: CardDetail | null;
  otherDetails: Readonly<Record<string, CardDetail>>;
  reminderSettings: StarSettings;
  celebrate: boolean;
  sampleStars?: number;
  today: string | null;
  waitingOnLetter: readonly string[];
  // Safe to spend, shown right after the greeting.
  top: ReactNode;
  // Coming up when there is no number on the card: right after the leading
  // card's module, before any other cards. Null when it sits under the number.
  ahead: ReactNode;
  // False when the next step is Find a card that fits, which says the same.
  quizPrompt: boolean;
  // The linked bank shows a credit card. Before the quiz (nothing tracked
  // yet), Home says so rather than inviting them as if they had none.
  bankCard: boolean;
}) {
  if (state.kind === "no_quiz") {
    return (
      <>
        <div className="flex items-end justify-between gap-3">
          <Greeting subtitle={bankCard ? BANK_CARD_COPY.greeting : "Let’s find a card that fits."} />
          <MascotStill pose="idle" size={72} className="shrink-0" />
        </div>
        {top}
        {quizPrompt ? <QuizPrompt answered={state.answered} bankCard={bankCard} /> : null}
        <Link
          href={ROUTES.addCard}
          className="min-h-11 content-center self-center text-body-s text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
        >
          {bankCard ? BANK_CARD_COPY.addCard : "I already have a card"}
        </Link>
        {ahead}
      </>
    );
  }

  if (state.kind === "no_card") {
    return (
      <>
        <Greeting subtitle="Here’s where your card search stands." />
        {top}
        <NextStep
          icon={Comment}
          title="No card fits yet"
          body={state.reason ?? NO_CARD_FALLBACK}
          action={{ href: ROUTES.results, label: "See why" }}
        />
        {ahead}
      </>
    );
  }

  if (state.kind === "matched") {
    const { card, fit } = state.result;
    // The words follow the rules' tier (copy/results.ts), so a stretch is never
    // introduced as a sure match. A not yet card is never the pick. A stretch
    // always has at least one caution: the first is shown, the rest are on the result.
    const likely = fit.tier === "likely_fit";
    return (
      <>
        <Greeting subtitle={`${RESULT_HEADLINES[fit.tier]}.`} />
        {top}
        <StatusCard
          title={cardDisplayName(card)}
          art={cardRewards(card.id)?.image ?? null}
          line={cardTypeLabel(card)}
          badge={<FitSignal tier={fit.tier} className={SENSITIVE} />}
          fact={{ label: "Annual fee", value: moneyAmount(card.annualFeeCents), number: true }}
          link={{ href: ROUTES.results, label: "See your match" }}
        />
        {likely ? (
          <NextStep
            icon={CircleCheck}
            title={card.preapprovalUrl ? "Check before you apply" : "Ready when you are"}
            body={
              card.preapprovalUrl
                ? "See if the issuer preapproves you first. The issuer says checking does not affect your credit score."
                : "Read the card’s details, then apply on the issuer’s site when you’re ready."
            }
            action={{ href: cardPath(card.id, "home"), label: "View card" }}
          />
        ) : (
          <NextStep
            icon={CircleInfo}
            title="What to know"
            body={fit.reasons[0] ?? RESULT_HEADLINES[fit.tier]}
            action={{ href: ROUTES.results, label: "See why" }}
          />
        )}
        {ahead}
      </>
    );
  }

  const { primary } = state;
  // Approved cards after the first keep their full module, which shrinks to
  // the set-up card once its three first-month steps are done, as the first
  // one does. Applied and denied cards, and an approved one whose details
  // could not be read, stay rows under "Your other cards".
  const fullOthers = state.others.filter((application) => application.status === "approved" && otherDetails[application.id]);
  const others = state.others.filter((application) => !fullOthers.includes(application));
  const otherModules = fullOthers.map((application) => {
    const cardDetail = otherDetails[application.id];
    return (
      <ApprovedCard
        key={application.id}
        application={application}
        autopayOn={cardDetail.autopayStatus === "on"}
        autopayPaymentType={cardDetail.autopayPaymentType ?? null}
        spendLimitSet={cardDetail.spendLimitCents != null}
        spendLimitCents={cardDetail.spendLimitCents ?? null}
        nextStatement={nextStatementLabel(cardDetail.statementClosingDay ?? null, today)}
        paymentReminderOn={paymentReminderOn(cardDetail, reminderSettings)}
        celebrate={false}
        sampleStars={sampleStars}
      />
    );
  });
  if (primary.status === "approved") {
    return (
      <>
        {celebrate ? <ApprovalHeading /> : <Greeting />}
        {top}
        <ApprovedCard
          application={primary}
          autopayOn={detail?.autopayStatus === "on"}
          autopayPaymentType={detail?.autopayPaymentType ?? null}
          spendLimitSet={detail?.spendLimitCents != null}
          spendLimitCents={detail?.spendLimitCents ?? null}
          nextStatement={nextStatementLabel(detail?.statementClosingDay ?? null, today)}
          paymentReminderOn={paymentReminderOn(detail, reminderSettings)}
          celebrate={celebrate}
          sampleStars={sampleStars}
        />
        {otherModules}
        {ahead}
        {others.length > 0 ? <OtherCards applications={others} waitingOnLetter={waitingOnLetter} /> : null}
      </>
    );
  }
  if (primary.status === "rejected") {
    return (
      <>
        <Greeting />
        {top}
        <DeniedCard
          application={primary}
          reason={detail?.denialReason ?? null}
          sampleStars={sampleStars}
        />
        {otherModules}
        {ahead}
        {others.length > 0 ? <OtherCards applications={others} waitingOnLetter={waitingOnLetter} /> : null}
      </>
    );
  }
  return (
    <>
      <Greeting subtitle="Here’s the latest on your card application." />
      {top}
      <TrackedCard application={primary} />
      <TrackedNextStep application={primary} />
      {otherModules}
      {ahead}
      {others.length > 0 ? <OtherCards applications={others} waitingOnLetter={waitingOnLetter} /> : null}
    </>
  );
}

const PILLS: Record<Application["status"], string> = {
  applied: "APPLIED",
  approved: "APPROVED",
  // Ben, 2026-10-23 (Flow 2 C9).
  rejected: "NOT APPROVED",
};

// An applied card, waiting on the issuer's decision.
function TrackedCard({ application }: { application: Application }) {
  const card = application.cardId ? findCard(application.cardId) : undefined;

  return (
    <StatusCard
      title={application.cardName}
      art={card ? (cardRewards(card.id)?.image ?? null) : null}
      line={<AppliedLine application={application} />}
      // "Status", not "Decision" (Katie, Dec 2): nothing is decided yet.
      fact={{ label: "Status", value: "Waiting to hear back" }}
      // A tracked card opens its card page (back returns Home). A card added
      // by hand that is not in the catalog has no page; its next step below
      // is the one action.
      link={card ? { href: cardPath(card.id, "home"), label: "View card details" } : undefined}
    />
  );
}

// While the student waits (persona walk, Nov 25): what to expect and what
// not to do. The catalog has no decision times, so the first line is the
// legal limit, in the waiting screen's words (Regulation B, 12 CFR
// 1002.9(a)(1), https://www.consumerfinance.gov/rules-policy/regulations/1002/9/).
// A new application usually means a hard credit check, which can lower a
// score a little (myFICO, https://www.myfico.com/credit-education/credit-reports/credit-checks-and-inquiries).
export const WHILE_YOU_WAIT = [
  "By law, an issuer has to tell you its decision within 30 days of getting your completed application.",
  "Don’t apply for other cards while you wait. Each application can lower your score a little.",
];

function TrackedNextStep({ application }: { application: Application }) {
  return (
    <NextStep
      icon={Hourglass}
      title="Did you hear back?"
      body="Tell us what the issuer decided and we’ll guide your next step."
      notes={WHILE_YOU_WAIT}
      action={{ href: applicationPath(application.id), label: "Update my status" }}
    />
  );
}

// "Applied Nov 28", as the approved card says "Approved Oct 22". A card
// tracked without an application date says how long since it was updated.
function AppliedLine({ application }: { application: Application }) {
  if (!application.appliedAt) return <UpdatedLine iso={application.statusUpdatedAt} />;
  const day = new Date(application.appliedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return <span suppressHydrationWarning>Applied {day}</span>;
}

// Home's card for a match or an application waiting on the issuer, drawn as
// the approved card is (Ben, Dec 1, after Katie's interview): a violet border
// with no glow, the issuer's card art, the name and one line, then one fact
// as label and value. Figma: Design Edits, "Home card: applied and match in
// the approved-card style".
function StatusCard({
  title,
  art,
  line,
  badge,
  fact,
  link,
}: {
  title: string;
  // The issuer's card art (rewards.ts image); CardArt draws a plain card without it.
  art: string | null;
  line: ReactNode;
  // The fit signal for a match, under the line.
  badge?: ReactNode;
  // number: drawn as the approved card's credit limit (the annual fee).
  fact: { label: string; value: string; number?: boolean };
  // Makes the whole card a link: in interviews students tapped the match card
  // on Home and nothing happened (2026-10-21).
  link?: { href: string; label: string };
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col gap-3.5 rounded-card border-[1.5px] border-violet bg-white p-5",
        link && "relative transition-transform duration-200 has-[a:hover]:bg-off-white/40 motion-safe:has-[a:active]:scale-[0.99]",
      )}
    >
      <div className="flex items-center gap-3">
        <CardArt src={art} sizes="56px" className="w-14" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="font-heading text-h6 font-medium text-navy">{title}</h2>
          <p className={cn(SENSITIVE, "text-[13px] leading-normal text-indigo-black/70")}>{line}</p>
          {badge}
        </div>
        {link ? (
          // The link's box covers the whole card (after:inset-0), so a tap anywhere opens it.
          <Link
            href={link.href}
            aria-label={link.label}
            className="flex size-11 shrink-0 items-center justify-end text-indigo-black/70 outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring"
          >
            <ChevronRight aria-hidden="true" width={16} height={16} />
          </Link>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <p className="text-body-s text-indigo-black">{fact.label}</p>
        <p className={cn(SENSITIVE, "text-navy", fact.number ? "font-number text-[2.25rem] leading-[2.75rem] font-semibold" : "font-heading text-h3 font-medium")}>
          {fact.value}
        </p>
      </div>
    </section>
  );
}

// The quiet card under the status card: an icon, a short title and line, and one action.
function NextStep({
  icon: IconComponent,
  title,
  body,
  notes,
  action,
}: {
  icon: Icon;
  title: string;
  body: string;
  // A few short lines under the body, as the waiting screen's list.
  notes?: string[];
  action: { href: string; label: string };
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-card border border-hairline bg-white p-5">
      <div className="flex items-center gap-3">
        <IconComponent aria-hidden="true" width={22} height={22} className="shrink-0 text-violet" />
        <div className="flex min-w-0 flex-1 flex-col gap-1 text-indigo-black">
          <h2 className="font-heading text-h6 font-medium">{title}</h2>
          {/* Can be a fit reason, which restates the student's answers. */}
          <p className={cn(SENSITIVE, "text-body-s")}>{body}</p>
        </div>
      </div>
      {notes ? (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-body-s text-indigo-black marker:text-violet">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <Link href={action.href} className={buttonVariants()}>
        {action.label}
        <ButtonChevron />
      </Link>
    </section>
  );
}

// "N questions to a card that fits" (Figma 407:442, drawn as a pop-up over the
// MVP2 home). Shown inline on the MVP1 home with the system's type. The count
// and the stars are the quiz's own (QUIZ_STEP_COUNT): the frame's 6 predates
// the spending question, and the quiz says "Question 1 of 7". Once started it
// counts what is left, as the quiz reopens on "Question 3 of 7" after two
// answers ("5 more questions"), and one star is lit per answer; before that,
// the first star is lit, as drawn. Words from quizProgress, as on Results.
// Not "your first card", as drawn: it may not be the student's first
// (Mikhaela, 2026-11-09), and Home cannot know before the quiz. When the
// bank shows a card (`bankCard`), the words say so (BANK_CARD_COPY).
function QuizPrompt({ answered, bankCard }: { answered: number; bankCard: boolean }) {
  const progress = quizProgress(answered);
  const heading = bankCard ? BANK_CARD_COPY.quizHeading(progress.questions) : `${progress.questions} to a card that fits`;
  const lit = (index: number) => (answered === 0 ? index === 0 : index < answered);
  return (
    <section aria-labelledby="quiz-prompt" className="flex flex-col rounded-card bg-off-white p-5">
      <ol aria-hidden="true" className="flex items-center gap-1.5">
        {Array.from({ length: QUIZ_STEP_COUNT }, (_, index) => (
          <li
            key={index}
            className={cn(
              "flex size-[22px] items-center justify-center rounded-full",
              lit(index) ? "bg-navy" : "border-[1.5px] border-indigo-black/70",
            )}
          >
            {lit(index) ? <Image src="/decor/star-large.svg" alt="" width={13} height={12} /> : null}
          </li>
        ))}
      </ol>
      <h2 id="quiz-prompt" className="pt-6 font-heading text-h3 font-medium text-indigo-black">
        {heading}
      </h2>
      <p className="pt-3 text-body-s text-indigo-black/70">
        {bankCard ? BANK_CARD_COPY.quizBody : "Light up each star and we’ll match you with cards built for where you are."}
      </p>
      <Link href={ROUTES.quiz} className={cn(buttonVariants({ chevron: false }), "mt-10")}>
        {progress.action}
      </Link>
    </section>
  );
}

// Each card opens where its next step is: an applied card Mark result, a
// denied card its five-step plan (or the denial options while it waits on the
// letter), as Home's own denied card does, and an approved card its setup
// list, as Home's approved card does (persona walk, Nov 25: a second card
// opened the old first-month plan, and a denied one the reason question again).
export function otherCardHref(application: Application, waitingOnLetter: readonly string[]): string {
  if (application.status === "applied") return applicationPath(application.id);
  if (application.status === "rejected") {
    return deniedPath(waitingOnLetter.includes(application.id) ? "options" : "plan", application.id);
  }
  return cardSetupPath(application.id);
}

function OtherCards({ applications, waitingOnLetter }: { applications: Application[]; waitingOnLetter: readonly string[] }) {
  return (
    <section aria-labelledby="other-cards" className="flex flex-col gap-3">
      <h2 id="other-cards" className="font-heading text-h6 font-medium text-indigo-black">
        Your other cards
      </h2>
      <ul className="flex flex-col gap-3">
        {applications.map((application) => (
          <li key={application.id}>
            <Link
              href={otherCardHref(application, waitingOnLetter)}
              className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-white px-5 py-4 hover:bg-off-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="min-w-0 truncate font-heading text-h6 font-medium text-navy">{application.cardName}</span>
              <StatusPill className={SENSITIVE}>{PILLS[application.status]}</StatusPill>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
