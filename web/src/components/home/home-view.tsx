import Bell from "@gravity-ui/icons/Bell";
import ChevronRight from "@gravity-ui/icons/ChevronRight";
import CircleCheck from "@gravity-ui/icons/CircleCheck";
import CircleInfo from "@gravity-ui/icons/CircleInfo";
import Comment from "@gravity-ui/icons/Comment";
import CreditCard from "@gravity-ui/icons/CreditCard";
import Hourglass from "@gravity-ui/icons/Hourglass";
import Image from "next/image";
import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { ApprovalHeading, ApprovedCard, StarConfetti } from "@/components/home/approved-card";
import { ComingUp } from "@/components/home/coming-up";
import { DeniedCard } from "@/components/home/denied-card";
import { ReminderArrival } from "@/components/home/reminder-arrival";
import { Greeting } from "@/components/home/greeting";
import { UpdatedLine } from "@/components/home/updated-line";
import { MascotStill } from "@/components/mascot/mascot";
import { SafeToSpendHome } from "@/components/safe-to-spend/home-card";
import { BottomNav } from "@/components/ui/bottom-nav";
import { ButtonChevron, buttonVariants } from "@/components/ui/button";
import { FitSignal } from "@/components/ui/fit-signal";
import { StatusPill } from "@/components/ui/status-pill";
import { findCard } from "@/lib/cards/catalog";
import { cardDisplayName, cardTypeLabel, NO_CARD_FALLBACK, RESULT_HEADLINES } from "@/lib/copy/results";
import { SENSITIVE } from "@/lib/analytics";
import type { Application } from "@/lib/api/application";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import type { ComingUpRow } from "@/lib/home/coming-up";
import { ALL_REMINDERS_ON, celebrating, nextStatementLabel, paymentReminderOn, type CardDetail, type HomeState, type StarSettings } from "@/lib/home/state";
import { moneyAmount } from "@/lib/money";
import { quizProgress } from "@/lib/quiz/progress";
import { QUIZ_STEP_COUNT } from "@/lib/quiz/spending";
import { applicationPath, cardPath, cardSetupPath, deniedPath, ROUTES, type ReminderKind } from "@/lib/routes";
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
// says. `comingUp` is Coming up's
// rows (D1): the dates ahead, shown under the card module when there are any.
// `today` is the student's calendar date (YYYY-MM-DD), for when a set-up
// card's next statement closes; null when it could not be read.
// `waitingOnLetter` are the ids of denied cards still waiting on the issuer's
// letter: among "Your other cards" they open the denial options, every other
// denied card its plan.
export function HomeView({
  state,
  initial,
  detail = null,
  reminderSettings = ALL_REMINDERS_ON,
  celebrateId = null,
  fromReminder = null,
  sampleStars,
  safeToSpend,
  bankSandbox = true,
  comingUp = [],
  today = null,
  waitingOnLetter = [],
}: {
  state: HomeState;
  initial: string;
  detail?: CardDetail | null;
  reminderSettings?: StarSettings;
  celebrateId?: string | null;
  fromReminder?: ReminderKind | null;
  sampleStars?: number;
  safeToSpend?: SafeToSpend | null;
  bankSandbox?: boolean;
  comingUp?: ComingUpRow[];
  today?: string | null;
  waitingOnLetter?: readonly string[];
}) {
  const celebrate = celebrating(state, celebrateId);
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      {/* No overflow clip on this column: Safari clips a fixed child to it, so
          the bottom bar stopped at the column's 390px on wider phones (Ben,
          2026-11-09). Home's content is clipped by its main instead. */}
      <div className="relative flex w-full max-w-phone flex-col">
        <header className="box-content flex h-11 items-center justify-between px-6 pt-[42px] pb-0.5">
          {/* The initial in a circle replaces the labeled Profile button (Flow 1 frames). */}
          <Link
            href={ROUTES.settings}
            aria-label="Profile"
            className="flex size-11 items-center justify-center rounded-pill border border-track bg-off-white font-heading text-[17px] font-medium text-navy transition-colors hover:bg-selected-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Image src="/mascot/astro-pig/avatar.png" alt={initial} width={40} height={40} className="rounded-input" />
          </Link>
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
              module (Ben, Nov 15; design's Home/Today, Figma 222:2211). */}
          <HomeContent
            state={state}
            detail={detail}
            reminderSettings={reminderSettings}
            celebrate={celebrate}
            sampleStars={sampleStars}
            today={today}
            waitingOnLetter={waitingOnLetter}
            top={safeToSpend !== undefined ? <SafeToSpendHome safeToSpend={safeToSpend} preview={!celebrate} sandbox={bankSandbox} /> : null}
            ahead={<ComingUp rows={comingUp} />}
          />
        </main>
        {celebrate ? <StarConfetti /> : null}
        {fromReminder ? <ReminderArrival kind={fromReminder} /> : null}
        <div className="sticky bottom-0">
          <BottomNav />
        </div>
      </div>
    </div>
  );
}

function HomeContent({
  state,
  detail,
  reminderSettings,
  celebrate,
  sampleStars,
  today,
  waitingOnLetter,
  top,
  ahead,
}: {
  state: HomeState;
  detail: CardDetail | null;
  reminderSettings: StarSettings;
  celebrate: boolean;
  sampleStars?: number;
  today: string | null;
  waitingOnLetter: readonly string[];
  // Safe to spend, shown right after the greeting.
  top: ReactNode;
  // Coming up: right after the leading card's module (safe to spend stays
  // first, above the card module: Ben, Nov 15), before any other cards.
  ahead: ReactNode;
}) {
  if (state.kind === "no_quiz") {
    return (
      <>
        <div className="flex items-end justify-between gap-3">
          <Greeting subtitle="Let’s find your first card." />
          <MascotStill pose="idle" size={72} className="shrink-0" />
        </div>
        {top}
        <QuizPrompt answered={state.answered} />
        <Link
          href={ROUTES.addCard}
          className="min-h-11 content-center self-center text-body-s text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-ring"
        >
          I already have a card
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
          subtitle={cardTypeLabel(card)}
          badge={<FitSignal tier={fit.tier} className={SENSITIVE} />}
          preview={{ name: cardDisplayName(card), kind: previewKind(card) }}
          rows={[{ label: "Annual fee", value: moneyAmount(card.annualFeeCents) }]}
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

  const { primary, others } = state;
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
        {ahead}
        {others.length > 0 ? <OtherCards applications={others} waitingOnLetter={waitingOnLetter} /> : null}
      </>
    );
  }
  return (
    <>
      <Greeting subtitle="Here’s the latest on your first card application." />
      {top}
      <TrackedCard application={primary} />
      <TrackedNextStep application={primary} />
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

function previewKind(card: { secured: boolean; studentsOnly: boolean }): string {
  if (card.secured) return "SECURED";
  if (card.studentsOnly) return "STUDENT";
  return "CREDIT";
}

// An applied card, waiting on the issuer's decision.
function TrackedCard({ application }: { application: Application }) {
  const card = application.cardId ? findCard(application.cardId) : undefined;
  const rows: Row[] = [{ label: "Decision", value: "Waiting to hear back" }];

  return (
    <StatusCard
      title={application.cardName}
      subtitle={<UpdatedLine iso={application.statusUpdatedAt} />}
      badge={<StatusPill className={SENSITIVE}>{PILLS[application.status]}</StatusPill>}
      preview={{ name: application.cardName, kind: card ? previewKind(card) : "CREDIT" }}
      rows={rows}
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

type Row = { label: string; value: string };

// The glowing card on Home: name, fit or status, card preview and detail rows.
function StatusCard({
  title,
  subtitle,
  badge,
  preview,
  rows,
  link,
}: {
  title: string;
  subtitle: ReactNode;
  // The fit signal for a match, the status pill for an application (G8).
  badge: ReactNode;
  preview: { name: string; kind: string };
  rows: Row[];
  // Makes the whole card a link: in interviews students tapped the match card
  // on Home and nothing happened (2026-10-21).
  link?: { href: string; label: string };
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex flex-col gap-3 rounded-card bg-white p-5 shadow-glow-form",
        link && "relative transition-transform duration-200 has-[a:hover]:bg-off-white/40 motion-safe:has-[a:active]:scale-[0.99]",
      )}
    >
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-[3px] text-indigo-black">
          <h2 className="font-heading text-h6 font-medium">{title}</h2>
          <p className="text-body-s">{subtitle}</p>
        </div>
        {badge}
      </div>
      <div aria-hidden="true" className="flex h-28 flex-col justify-between rounded-input bg-off-white p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="line-clamp-2 font-heading text-h6 font-medium text-navy">{preview.name}</p>
          <CreditCard width={22} height={22} className="shrink-0 text-violet" />
        </div>
        <div className="flex items-end justify-between text-indigo-black">
          <p className="font-number text-number-s whitespace-pre">{"••••  ••••  ••••"}</p>
          <p className="text-body-s">{preview.kind}</p>
        </div>
      </div>
      <div className="h-px bg-hairline" />
      <dl className="flex flex-col gap-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start justify-between gap-3 text-body-s">
            <dt className="text-indigo-black">{row.label}</dt>
            <dd className={cn(SENSITIVE, "font-semibold text-navy")}>{row.value}</dd>
          </div>
        ))}
      </dl>
      {link ? (
        // The link's box covers the whole card (after:inset-0), so a tap anywhere opens it.
        <Link
          href={link.href}
          className="flex min-h-11 items-center justify-between rounded-input text-body-s font-semibold text-violet outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring"
        >
          {link.label}
          <ChevronRight aria-hidden="true" width={16} height={16} />
        </Link>
      ) : null}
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

// "N questions to your first card" (Figma 407:442, drawn as a pop-up over the
// MVP2 home). Shown inline on the MVP1 home with the system's type. The count
// and the stars are the quiz's own (QUIZ_STEP_COUNT): the frame's 6 predates
// the spending question, and the quiz says "Question 1 of 7". Once started it
// counts what is left, as the quiz reopens on "Question 3 of 7" after two
// answers ("5 more questions"), and one star is lit per answer; before that,
// the first star is lit, as drawn. Words from quizProgress, as on Results.
function QuizPrompt({ answered }: { answered: number }) {
  const progress = quizProgress(answered);
  const heading = `${progress.questions} to your first card`;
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
        Light up each star and we’ll match you with cards built for where you are.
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
