import type { Metadata } from "next";

import { HomeView } from "@/components/home/home-view";
import type { Student } from "@/lib/api/auth";
import type { SafeToSpend } from "@/lib/api/safe-to-spend";
import { comingUpRows, planDates } from "@/lib/home/coming-up";
import { nextStep, nextStepInputs } from "@/lib/home/next-step";
import { ALL_REMINDERS_ON, homeState, needsDetail, profileInitial } from "@/lib/home/state";
import { plaidConfig } from "@/lib/plaid/config";
import { loadBankFindings } from "@/lib/safe-to-spend/findings";
import { linkAccess } from "@/lib/plaid/pilot";
import { loadSafeToSpend } from "@/lib/plaid/store";
import { nextStepEmailsOn, recordNextStep, stepToRecord } from "@/lib/reminders/next-step-record";
import { CELEBRATE_PARAM, REMINDER_PARAM, reminderKindParam, ROUTES } from "@/lib/routes";
import { requireStudent } from "@/lib/session";
import { loadApplicationDetail, loadComingUpCards, loadNextStepData, loadReminderSettings, loadStudentSnapshot, loadWaitingOnLetter } from "@/lib/student-data";

export const metadata: Metadata = { title: "Home | CENSE" };

// No bank, and none can be linked yet (Ben, Dec 4): "none" outside the pilot,
// "full" in it with no room left (their allowance or the team's budget used).
type CannotLink = { cannotLink: "none" | "full" };

type SafeToSpendCard = { value: SafeToSpend | null; sandbox: boolean } | CannotLink | undefined;

// Home's safe to spend card: the student's bank, null to invite them to link
// one, or undefined to leave the card out. Left out when safe to spend is off
// and when a read fails. In production a student with no bank who cannot link
// one (not in the pilot, or no room left, lib/plaid/pilot.ts) gets which of
// the two it is: no card, as there is nothing to invite them to, but Home
// still finds them a next step and says why there is no Link. A student with a bank is never asked
// about the pilot. `sandbox` picks the invitation's words.
async function safeToSpendCard(student: Student): Promise<SafeToSpendCard> {
  const config = plaidConfig();
  if (!config) return undefined;
  const sandbox = config.environment === "sandbox";
  const loaded = await loadSafeToSpend(student);
  if (!loaded.ok) return undefined;
  if (loaded.value && !loaded.value.answered) {
    const found = await loadBankFindings(student);
    if (found.ok) return found.value ? { value: found.value.safeToSpend, sandbox } : undefined;
  }
  if (loaded.value) return { value: loaded.value, sandbox };
  const access = await linkAccess(student, config);
  if (!access.ok) return undefined;
  if (access.value !== "open") return { cannotLink: access.value };
  return { value: null, sandbox };
}

// Read on the server, so Home never flashes a loading state. Opened from an
// older reminder email's button (?reminder=<kind>; new ones open Updates), it counts the visit; a
// signed-out student comes back to the same address after signing in.
export default async function HomePage({ searchParams }: PageProps<"/home">) {
  const params = await searchParams;
  const fromReminder = reminderKindParam(params[REMINDER_PARAM]);
  const student = await requireStudent(fromReminder ? `${ROUTES.home}?${REMINDER_PARAM}=${fromReminder}` : ROUTES.home);
  const { applications, quiz, quizAnswered } = await loadStudentSnapshot(student);
  const state = homeState(applications, quiz, quizAnswered);
  // The next step's own reads (confirmed budget, last month, goal) start now
  // and run alongside the reads below. Only with safe to spend on: every step
  // starts from the bank, or from knowing none can be linked yet.
  const nextStepData = plaidConfig()
    ? loadNextStepData(student).catch(() => {
        console.warn(JSON.stringify({ event: "next_step_read_failed" }));
        return null;
      })
    : null;
  // The leading card's denial reason and autopay, read the same way as
  // GET /applications/{id}. Only those fields reach the page. An approved
  // card's reminder star also needs the student's reminder settings.
  // Safe to spend (US-12) is read alongside, only when Plaid is set up
  // (safeToSpendCard). A failed read leaves its card out rather than failing
  // Home. So does Coming
  // up's (D1): the approved cards' dates, with the bills from safe to spend.
  // Denied cards listed under "Your other cards" open their plan, or their
  // denial options while they wait on the letter (read only when listed).
  const otherDenied = state.kind === "tracking" && state.others.some((application) => application.status === "rejected");
  // Every other approved card shows its full module too (Ben, Dec 10), so
  // each needs its own details. One that cannot be read falls back to a row.
  const otherApproved = state.kind === "tracking" ? state.others.filter((application) => application.status === "approved") : [];
  const primaryApproved = state.kind === "tracking" && state.primary.status === "approved";
  const [detailAndSettings, moneyCard, comingUpCards, waitingOnLetter, otherDetailRows, otherSettings] = await Promise.all([
    needsDetail(state)
      ? Promise.all([
          loadApplicationDetail(student, state.primary.id),
          state.primary.status === "approved" ? loadReminderSettings(student) : ALL_REMINDERS_ON,
        ])
      : null,
    safeToSpendCard(student),
    loadComingUpCards(student),
    otherDenied ? loadWaitingOnLetter(student) : [],
    Promise.all(otherApproved.map((application) => loadApplicationDetail(student, application.id).catch(() => null))),
    otherApproved.length > 0 && !primaryApproved ? loadReminderSettings(student) : null,
  ]);
  const [detail, primarySettings] = detailAndSettings ?? [null, ALL_REMINDERS_ON];
  const settings = otherSettings ?? primarySettings;
  const otherDetails = Object.fromEntries(
    otherApproved.flatMap((application, index) => {
      const row = otherDetailRows[index];
      return row ? [[application.id, cardDetailOf(row)]] : [];
    }),
  );
  const cannotLink = moneyCard && "cannotLink" in moneyCard ? moneyCard.cannotLink : null;
  const linkClosed = cannotLink !== null;
  const safeToSpend = moneyCard && "cannotLink" in moneyCard ? undefined : moneyCard;
  const celebrateId = params[CELEBRATE_PARAM];
  // With a bank linked, Coming up looks as many days ahead as the number says
  // it covers (safe to spend's own `days`), so the two cannot drift apart;
  // with none, its default (COMING_UP_DAYS). Paydays and the bills found in
  // the bank that the number holds money for come from its own plan.
  const linked = safeToSpend?.value ?? null;
  const comingUp = comingUpCards
    ? comingUpRows({ ...comingUpCards, bills: linked?.bills ?? [], ...planDates(linked?.plan), days: linked?.days })
    : [];
  // Home's one next step (priority rules). Left out when any of its reads
  // failed, so it never guesses from missing data. A student who cannot link
  // a bank yet still gets one: the rules skip Link your bank.
  const stepData = await nextStepData;
  const step =
    stepData && (safeToSpend || linkClosed) && comingUpCards
      ? nextStep(
          nextStepInputs({
            safeToSpend: safeToSpend?.value ?? null,
            canLink: !linkClosed,
            budgetChecked: stepData.budgetChecked,
            lastMonth: stepData.lastMonth,
            applications,
            approvedCards: comingUpCards.cards,
            leadingCardId: state.kind === "tracking" && state.primary.status === "approved" ? state.primary.id : null,
            quiz: quiz.kind === "quiz_unfinished" ? "unfinished" : quiz.kind,
            goal: stepData.goal,
          }),
        )
      : null;
  // The next step email (NEXT_STEP_EMAILS=on only): tell the database which
  // step Home is showing, so the daily job can email about one left waiting
  // without working it out itself. Only when the step was worked out: a
  // failed read is not "no step". Never fails Home.
  if (nextStepEmailsOn() && stepData && (safeToSpend || linkClosed) && comingUpCards) {
    await recordNextStep(student, stepToRecord(step, stepData.goal?.acceptedMonthlyCents != null));
  }
  return (
    <HomeView
      state={state}
      initial={profileInitial(student.email)}
      detail={detail && cardDetailOf(detail)}
      otherDetails={otherDetails}
      reminderSettings={{ paymentDue: settings.paymentDue, statementClosing: settings.statementClosing, emailsOn: settings.emailsOn }}
      celebrateId={typeof celebrateId === "string" ? celebrateId : null}
      fromReminder={fromReminder}
      nextStep={step}
      safeToSpend={safeToSpend?.value}
      bankSandbox={safeToSpend?.sandbox ?? true}
      bankCannotLink={cannotLink}
      comingUp={comingUp}
      today={comingUpCards?.today ?? null}
      waitingOnLetter={waitingOnLetter ?? []}
    />
  );
}

// Only these fields of a card's details reach the page.
function cardDetailOf(detail: NonNullable<Awaited<ReturnType<typeof loadApplicationDetail>>>) {
  return {
    denialReason: detail.denialReason,
    denialReasonNote: detail.denialReasonNote,
    autopayStatus: detail.autopayStatus,
    autopayPaymentType: detail.autopayPaymentType,
    statementClosingDay: detail.statementClosingDay,
    paymentDueDay: detail.paymentDueDay,
    spendLimitCents: detail.spendLimitCents,
  };
}
