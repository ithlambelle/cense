import { suggestedSpendLimitCents } from "@/lib/plan/spend-limit";

// Every screen address in one place, and the only places a visitor may be
// sent after signing in.
import type { GoalPreset } from "./goals/presets";

export const ROUTES = {
  welcome: "/",
  cards: "/cards",
  signIn: "/sign-in",
  signUp: "/sign-up",
  quiz: "/quiz",
  results: "/results",
  home: "/home",
  settings: "/settings",
  // Reminder settings (Figma 222:2344): reminder emails on or off, and each
  // kind. Opened from Your account and from the footer of every reminder email.
  reminderSettings: "/settings/reminders",
  // Decides where a student lands after signing in.
  start: "/start",
  // First sign-in (Flow 1, Figma 821:8408), for a student who has not seen
  // the welcome (profiles.welcomed_at): the welcome (W1 then W2), Link your
  // bank (E1), and after Skip for now, Your next step without a bank (N3).
  startWelcome: "/start/welcome",
  startLinkBank: "/start/link-bank",
  startNextStep: "/start/next-step",
  // After "Looks right?" (US-17, Demo Day steps 4 and 5): Pick a goal, then
  // Your plan, then Home. No Figma frames yet.
  startGoal: "/start/goal",
  startPlan: "/start/plan",
  // The rejection guide (Figma Denial Overview frames).
  denied: "/denied",
  // The retired first-month plan: redirects to a card's setup list (old links).
  plan: "/plan",
  // For a student who already has a card.
  addCard: "/home/add-card",
  forgotPassword: "/forgot-password",
  // Opened from the password reset email: a Continue button that verifies the
  // link (so a mail scanner opening it, or a link someone else sent, signs no
  // one in), then Set a new password.
  resetPasswordConfirm: "/reset-password/confirm",
  resetPassword: "/reset-password",
  // Safe to spend on a linked bank, sandbox or the production pilot (US-12): Your money (Today and This
  // month tabs, Figma 709:1520 and 709:1769), the consent screen before Link,
  // and who covers which bills.
  safeToSpend: "/safe-to-spend",
  safeToSpendConnect: "/safe-to-spend/connect",
  safeToSpendSetup: "/safe-to-spend/setup",
  safeToSpendReading: "/safe-to-spend/reading",
  // "What's the least you're sure you'll make in a month?" (Dec 7).
  safeToSpendIncome: "/safe-to-spend/income",
  // Profile, "Paychecks you answered": each answer about a payer, with Undo (Dec 8).
  answeredPaychecks: "/safe-to-spend/paychecks",
  // Security and privacy (the "Soon" row of Profile, Figma 222:2282): the
  // Analytics switch and Delete my account.
  privacy: "/settings/privacy",
  // The public privacy policy, open signed out (linked from sign-up and Link
  // your bank).
  privacyPolicy: "/privacy",
  // Accounts (Figma E4, 709:1609): the linked bank's Refresh now, Change your
  // answers and Disconnect bank, opened from Profile once a bank is linked.
  accounts: "/settings/accounts",
  // Safe to spend (Ben, Dec 4): every linked account, with "Count this
  // account in safe to spend" for each. Opened from Profile once a bank is linked.
  countedAccounts: "/settings/safe-to-spend",
  // Where a student lands, signed out, once their account is deleted.
  accountDeleted: "/account-deleted",
  // Where Log out and Switch account land (Flow F, F8): Welcome back, with
  // Google and email sign-in.
  signedOut: "/signed-out",
  // Updates (US-08, Flow B N1): each sent reminder as a card the student can
  // act on, snooze or dismiss. Opened from a reminder email and Home's bell.
  updates: "/updates",
  // Penny's starters, the topics and Ask Penny (Flow 5).
  learn: "/learn",
  penny: "/learn/penny",
  // Every date that matters this month: card dates, bills and pay (Figma C1).
  calendar: "/calendar",
} as const;

// Pick a goal with one goal already picked and its suggestion filled in
// (?preset=), as Home's next step "Start your emergency fund" opens it.
export const PRESET_PARAM = "preset";

// `fromAccount` when opened from Profile's Goal and plan row (Ben, Dec 5):
// the flag goes with the student between Pick a goal and Your plan, and Back,
// Not now, Remove and the plan's last button return to Profile, not Home.
export function startGoalPath(preset?: GoalPreset, fromAccount = false): string {
  const query = [preset ? `${PRESET_PARAM}=${preset}` : null, fromAccount ? `from=${FROM_ACCOUNT}` : null].filter(Boolean).join("&");
  return query ? `${ROUTES.startGoal}?${query}` : ROUTES.startGoal;
}

export function startPlanPath(fromAccount = false): string {
  return fromAccount ? `${ROUTES.startPlan}?from=${FROM_ACCOUNT}` : ROUTES.startPlan;
}

// Your money's tabs: Today (how safe to spend adds up) or This month (the budget).
export type YourMoneyTab = "today" | "month";

export function yourMoneyPath(tab: YourMoneyTab = "today"): string {
  return tab === "today" ? ROUTES.safeToSpend : `${ROUTES.safeToSpend}?tab=month`;
}

// One step of who covers which bills (1 to 5), or the set-aside (6).
// `fromAccount` when opened from Profile's Budget answers row: Back on the
// first step and Save return to Profile, not Your money or Home.
export function safeToSpendSetupPath(step = 1, fromAccount = false): string {
  const query = [step === 1 ? null : `step=${step}`, fromAccount ? `from=account` : null].filter(Boolean).join("&");
  return query ? `${ROUTES.safeToSpendSetup}?${query}` : ROUTES.safeToSpendSetup;
}

// The least-you-make question, opened after the reading's Looks right
// (Pick a goal follows), from Budget answers (Profile follows), or from Home.
export type IncomeFrom = "reading" | "account" | "home";
export function safeToSpendIncomePath(from: IncomeFrom = "home"): string {
  return from === "home" ? ROUTES.safeToSpendIncome : `${ROUTES.safeToSpendIncome}?from=${from}`;
}
export function incomeFrom(value: unknown): IncomeFrom {
  return value === "reading" || value === "account" ? value : "home";
}

// Keeps the tracked card with the student as they move between screens.
function withApplication(path: string, applicationId: string | null): string {
  return applicationId ? `${path}?application=${encodeURIComponent(applicationId)}` : path;
}

// Where a student marks what the issuer decided for one tracked card. `from`
// works like the card page's: "card" means it was opened from that card's page.
// "setup" means the card setup list (US-10), for the payment reminder screen.
export type ApplicationOrigin = "card" | "setup";

export function applicationPath(applicationId: string, from?: ApplicationOrigin): string {
  const path = `/applications/${encodeURIComponent(applicationId)}`;
  return from ? `${path}?from=${from}` : path;
}

// Card setup and autopay for one approved card (US-10, Figma Flow C 477:1493):
// the setup list (I1), the issuer's autopay steps (I2), "Did you turn on
// autopay?" (I3) and "Autopay is on" (I5).
export function cardSetupPath(applicationId: string): string {
  return `${applicationPath(applicationId)}/setup`;
}

// Where an autopay or spend limit screen was opened from, so Back and Save
// return there: the setup list ("setup", the default), Home's star ("home",
// spend limit only) or the card's own page ("card"). Opened from the card's
// page, `cardFrom` is where that page was itself opened from, so its Back
// still goes there afterwards, as paymentRemindersPath does.
export type SetupOrigin = "setup" | "home" | "card";
export type AutopayOrigin = Exclude<SetupOrigin, "home">;

function withSetupOrigin(path: string, from?: SetupOrigin, cardFrom?: CardOrigin): string {
  if (!from || from === "setup") return path;
  const params = new URLSearchParams({ from });
  if (from === "card" && cardFrom) params.set("card_from", cardFrom);
  return `${path}?${params}`;
}

export function autopayStepsPath(applicationId: string, from?: AutopayOrigin, cardFrom?: CardOrigin): string {
  return withSetupOrigin(`${cardSetupPath(applicationId)}/autopay`, from, cardFrom);
}

export function autopayConfirmPath(applicationId: string, from?: AutopayOrigin, cardFrom?: CardOrigin): string {
  return withSetupOrigin(`${cardSetupPath(applicationId)}/autopay/confirm`, from, cardFrom);
}

export function autopayOnPath(applicationId: string, from?: AutopayOrigin, cardFrom?: CardOrigin): string {
  return withSetupOrigin(`${cardSetupPath(applicationId)}/autopay/on`, from, cardFrom);
}

// An autopay screen's origin read back from an address: the card's page only
// when it says so.
export function autopayOrigin(value: string | string[] | undefined): AutopayOrigin {
  return value === "card" ? "card" : "setup";
}

// Back to the card's page, as it was opened. A card not in the catalog has no
// page, so it falls back to the setup list.
function setupCardLink(applicationId: string, cardId: string | null, cardFrom: CardOrigin | undefined): { href: string; label: string } {
  return cardId ? { href: cardPath(cardId, cardFrom), label: "Card details" } : { href: cardSetupPath(applicationId), label: "Card setup" };
}

// Back from the issuer's autopay steps (I2) and "Autopay is on" (I5), and
// where "Not yet" on I3 goes.
export function autopayBackLink(
  applicationId: string,
  from: AutopayOrigin,
  cardId: string | null = null,
  cardFrom?: CardOrigin,
): { href: string; label: string } {
  return from === "card" ? setupCardLink(applicationId, cardId, cardFrom) : { href: cardSetupPath(applicationId), label: "Card setup" };
}

// The spend limit screens (US-04, Figma Flow A 477:1005): "What is your credit
// limit?" (S1), "A limit to try this month" (S2) and "Pick your limit" (S3).
// `from` is where the student started: Home's star ("home"), the card's page
// ("card", with `cardFrom`) or the setup list ("setup", the default). Back
// from S1 and S2, and every save, return there.
export type SpendLimitOrigin = SetupOrigin;

function spendLimitStep(applicationId: string, step: string, from?: SpendLimitOrigin, cardFrom?: CardOrigin): string {
  return withSetupOrigin(`${cardSetupPath(applicationId)}/spend-limit${step}`, from, cardFrom);
}

export function spendLimitCreditPath(applicationId: string, from?: SpendLimitOrigin, cardFrom?: CardOrigin): string {
  return spendLimitStep(applicationId, "", from, cardFrom);
}

export function spendLimitSuggestionPath(applicationId: string, from?: SpendLimitOrigin, cardFrom?: CardOrigin): string {
  return spendLimitStep(applicationId, "/suggestion", from, cardFrom);
}

export function spendLimitPickPath(applicationId: string, from?: SpendLimitOrigin, cardFrom?: CardOrigin): string {
  return spendLimitStep(applicationId, "/pick", from, cardFrom);
}

// Where "Set a spend limit" opens: S2 when the card has a credit limit, or S1
// to ask for it first (the frames' branch, 477:1087). With a limit of their
// own saved (`savedCents`, not the suggestion), S3, which opens on it: S2
// shows only the suggestion (persona walk, Nov 25).
export function spendLimitPath(
  applicationId: string,
  creditLimitCents: number | null,
  from?: SpendLimitOrigin,
  cardFrom?: CardOrigin,
  savedCents: number | null = null,
): string {
  if (creditLimitCents === null || creditLimitCents <= 0) return spendLimitCreditPath(applicationId, from, cardFrom);
  if (savedCents !== null && savedCents !== suggestedSpendLimitCents(creditLimitCents)) {
    return spendLimitPickPath(applicationId, from, cardFrom);
  }
  return spendLimitSuggestionPath(applicationId, from, cardFrom);
}

// A spend limit screen's origin read back from an address: Home or the card's
// page only when it says so.
export function spendLimitOrigin(value: string | string[] | undefined): SpendLimitOrigin {
  return value === "home" || value === "card" ? value : "setup";
}

export function spendLimitBackLink(
  applicationId: string,
  from: SpendLimitOrigin,
  cardId: string | null = null,
  cardFrom?: CardOrigin,
): { href: string; label: string } {
  if (from === "home") return { href: ROUTES.home, label: "Home" };
  if (from === "card") return setupCardLink(applicationId, cardId, cardFrom);
  return { href: cardSetupPath(applicationId), label: "Card setup" };
}

// "I haven’t heard yet" for one tracked card. `from` is Mark result's, so its
// back arrow returns to the card page or Home the student came from.
export function waitingPath(applicationId: string, from?: ApplicationOrigin): string {
  const path = `${applicationPath(applicationId)}/waiting`;
  return from ? `${path}?from=${from}` : path;
}

// Where the quiz was opened from. Its back arrow on the first question
// returns there instead of always Home. Anything else, including a
// hand-typed value, means Home. "start" is first sign-in's Your next step
// (N3), whose "Not yet" opens the quiz.
export type QuizOrigin = "cards" | "results" | "account" | "start";

export function quizPath(from?: QuizOrigin): string {
  return from ? `${ROUTES.quiz}?from=${from}` : ROUTES.quiz;
}

export function quizBackHref(from: string | string[] | undefined): string {
  if (from === "cards") return ROUTES.cards;
  if (from === "results") return ROUTES.results;
  if (from === "account") return ROUTES.settings;
  if (from === "start") return ROUTES.startNextStep;
  return ROUTES.home;
}

// Cards and Add a card opened from Profile (Flow F, F6 and F7): the back
// arrow, and Add card's Save and Cancel, return to Profile.
export const FROM_ACCOUNT = "account";

export function fromAccount(path: typeof ROUTES.cards | typeof ROUTES.addCard): string {
  return `${path}?from=${FROM_ACCOUNT}`;
}

// True when a screen's `from` says it was opened from Profile.
export function openedFromAccount(from: string | string[] | undefined): boolean {
  return from === FROM_ACCOUNT;
}

// Home right after Mark result saves a new approval. Home celebrates that
// card once and drops the flag from the address, so a reload is calm. There
// is no approved_at column, so this arrival is the only time the date is known.
export const CELEBRATE_PARAM = "celebrate";

export function celebratePath(applicationId: string): string {
  return `${ROUTES.home}?${CELEBRATE_PARAM}=${encodeURIComponent(applicationId)}`;
}

// Payment reminders for one approved card (US-08): its closing and due days
// and the reminder emails. Home's "Choose your reminders" row and card setup open it, and
// the card's own page with `from` "card", so Back and Save return there.
// `cardFrom` is where that card page was itself opened from, so its Back
// still goes there afterwards (Home, not the card list).
export function paymentRemindersPath(applicationId: string, from?: ApplicationOrigin, cardFrom?: CardOrigin): string {
  const path = `${applicationPath(applicationId)}/reminders`;
  if (!from) return path;
  const params = new URLSearchParams({ from });
  if (cardFrom) params.set("card_from", cardFrom);
  return `${path}?${params}`;
}

// The reminder kinds an email can be about (reminders.kind).
export const REMINDER_KINDS = ["statement_closing", "payment_due", "check_autopay", "reapply", "heard_back", "letter_check"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

// Where a reminder email's button goes: Updates, where the same reminder is a
// card (Flow B), marked with the email's kind so the visit is counted
// (reminder_email_clicked) and the mark then dropped. Nothing about the
// student is in the link. Home still counts an old email's /home?reminder=.
export const REMINDER_PARAM = "reminder";

export function reminderArrivalPath(kind: ReminderKind): string {
  return `${ROUTES.updates}?${REMINDER_PARAM}=${kind}`;
}

// The follow-up for one reminder (Flow B N3), and the screen after a snooze (N4).
export function updatePath(reminderId: string): string {
  return `${ROUTES.updates}/${encodeURIComponent(reminderId)}`;
}

export function updateSnoozedPath(reminderId: string): string {
  return `${updatePath(reminderId)}/snoozed`;
}

export function reminderKindParam(value: string | string[] | undefined): ReminderKind | null {
  return typeof value === "string" && (REMINDER_KINDS as readonly string[]).includes(value) ? (value as ReminderKind) : null;
}

// The rejection guide's screens, starting from Denial Options.
const DENIED_STEPS = {
  options: ROUTES.denied,
  plan: `${ROUTES.denied}/plan`,
  noLetter: `${ROUTES.denied}/no-letter`,
  fixable: `${ROUTES.denied}/fixable`,
  reminder: `${ROUTES.denied}/reminder`,
  reminderSaved: `${ROUTES.denied}/reminder/saved`,
  secondLook: `${ROUTES.denied}/second-look`,
} as const;

export type DeniedStep = keyof typeof DENIED_STEPS;

// One rejection guide screen for a tracked card. Without a card the screens
// still open, and ask the student to start from the card on Home.
export function deniedPath(step: DeniedStep, applicationId: string | null): string {
  return withApplication(DENIED_STEPS[step], applicationId);
}

// Where a card page was opened from. Its back arrow returns there instead of
// always to the card list: in solution interviews (2026-10-17, 2026-10-18)
// students who opened their match could not get back to it.
export type CardOrigin = "results" | "home";

export function cardPath(cardId: string, from?: CardOrigin): string {
  const path = `/cards/${encodeURIComponent(cardId)}`;
  return from ? `${path}?from=${from}` : path;
}

// A card page's origin read back from an address: only the ones above.
export function cardOrigin(value: string | string[] | undefined): CardOrigin | undefined {
  return value === "results" || value === "home" ? value : undefined;
}

// The card page's back arrow for each origin. Anything else, including a
// hand-typed value, falls back to the card list.
export function cardBackLink(from: string | string[] | undefined): { href: string; label: string } {
  if (from === "results") return { href: ROUTES.results, label: "Your match" };
  if (from === "home") return { href: ROUTES.home, label: "Home" };
  return { href: ROUTES.cards, label: "Cards" };
}

// The payment reminder screen's back arrow, and where a save goes. Opened from
// the card's page ("card"), it returns to that page as it was opened, with its
// own origin; anything else goes Home, where the reminder star is.
export function remindersBackLink(
  from: string | string[] | undefined,
  cardFrom: string | string[] | undefined,
  cardId: string | null,
  // Opened from the card setup list ("setup"), Back and Save return there.
  applicationId?: string,
): { href: string; label: string } {
  if (from === "card" && cardId) return { href: cardPath(cardId, cardOrigin(cardFrom)), label: "Card details" };
  if (from === "setup" && applicationId) return { href: cardSetupPath(applicationId), label: "Card setup" };
  return { href: ROUTES.home, label: "Home" };
}

// Mark result's back arrow. "card" returns to the tracked card's page, given
// only when that card is in the catalog. Anything else goes Home.
export function applicationBackLink(from: string | string[] | undefined, cardId: string | null): { href: string; label: string } {
  if (from === "card" && cardId) return { href: cardPath(cardId), label: "Card details" };
  return { href: ROUTES.home, label: "Home" };
}

// One Learn topic's checked questions (Flow 5, A1).
export function learnTopicPath(topic: string): string {
  return `${ROUTES.learn}/${encodeURIComponent(topic)}`;
}

// One checked answer as a page to read, inside its topic (Learn).
export function learnAnswerPath(topic: string, answer: string): string {
  return `${learnTopicPath(topic)}/${encodeURIComponent(answer)}`;
}

// Ask Penny, showing one checked answer when `answer` is given. `from` is
// where it was opened: "learn", or a topic's slug. Its back arrow returns there.
export function pennyPath(answer?: string, from?: string): string {
  const params = new URLSearchParams();
  if (answer) params.set("answer", answer);
  if (from) params.set("from", from);
  const query = params.toString();
  return query ? `${ROUTES.penny}?${query}` : ROUTES.penny;
}

const NEXT_ALLOW_LIST: readonly string[] = [
  ROUTES.quiz,
  ROUTES.results,
  ROUTES.home,
  ROUTES.safeToSpend,
  ROUTES.safeToSpendConnect,
  ROUTES.safeToSpendSetup,
  // The questions opened from Profile's Budget answers row, so signing in
  // comes back to them and Back and Save still return to Profile. This exact
  // address only: no other step or query.
  safeToSpendSetupPath(1, true),
  ROUTES.safeToSpendReading,
  // The least-you-make question, from each place it opens.
  safeToSpendIncomePath("home"),
  safeToSpendIncomePath("reading"),
  safeToSpendIncomePath("account"),
  ROUTES.answeredPaychecks,
  ROUTES.startGoal,
  ROUTES.startPlan,
  // Goal and plan opened from Profile, so signing in comes back to them and
  // their buttons still return to Profile. These exact addresses only.
  startGoalPath(undefined, true),
  startPlanPath(true),
  ROUTES.settings,
  ROUTES.reminderSettings,
  ROUTES.accounts,
  ROUTES.countedAccounts,
  ROUTES.learn,
  ROUTES.penny,
  ROUTES.updates,
  ROUTES.calendar,
  // An old reminder email's button (before Updates), still counted on Home.
  ...REMINDER_KINDS.map((kind) => `${ROUTES.home}?${REMINDER_PARAM}=${kind}`),
  // A reminder email's button, opened while signed out: Home still counts the visit.
  ...REMINDER_KINDS.map(reminderArrivalPath),
];

// A Learn topic page, so a signed-out visitor returns to it after signing in.
const LEARN_TOPIC_PATH = /^\/learn\/[a-z-]{1,40}$/;

// One answer's page inside a topic, for the same reason.
const LEARN_ANSWER_PATH = /^\/learn\/[a-z-]{1,40}\/[a-z-]{1,60}$/;

// A card page, for a visitor who pressed an issuer button while signed out.
const CARD_PATH = /^\/cards\/[a-z0-9-]{1,100}$/;

// A tracked card's screens opened from Home (update, waiting, payment
// reminders), so a signed-out visitor returns to the one they were on.
const APPLICATION_PATH = /^\/applications\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/waiting|\/reminders|\/setup|\/setup\/autopay|\/setup\/autopay\/confirm|\/setup\/autopay\/on|\/setup\/spend-limit|\/setup\/spend-limit\/suggestion|\/setup\/spend-limit\/pick)?$/;

// One reminder's follow-up, for a signed-out student opening it.
const UPDATE_PATH = /^\/updates\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns the path only when it is one this app chose. A `next` value read
// from the address bar is attacker-controlled, so anything else is dropped.
export function allowedNext(value: string | null | undefined): string | null {
  if (!value) return null;
  if (NEXT_ALLOW_LIST.includes(value) || CARD_PATH.test(value) || APPLICATION_PATH.test(value) || UPDATE_PATH.test(value) || LEARN_TOPIC_PATH.test(value) || LEARN_ANSWER_PATH.test(value)) {
    return value;
  }
  return null;
}

export function signInPath(next: string | null): string {
  const allowed = allowedNext(next);
  return allowed ? `${ROUTES.signIn}?next=${encodeURIComponent(allowed)}` : ROUTES.signIn;
}

export function signUpPath(next: string | null): string {
  const allowed = allowedNext(next);
  return allowed ? `${ROUTES.signUp}?next=${encodeURIComponent(allowed)}` : ROUTES.signUp;
}

export function googleSignInPath(next: string | null): string {
  return `/api/v1/auth/google?next=${encodeURIComponent(allowedNext(next) ?? ROUTES.start)}`;
}
