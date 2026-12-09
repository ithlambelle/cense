import { z } from "zod";

import { GOAL_PRESETS } from "./goals/presets";
import { NEXT_STEP_IDS } from "./home/next-step";
import { PENNY_ANSWER_IDS } from "./penny/answers";
import { QUESTION_TOPICS } from "./penny/question-topic";
import { EXPLAINED_IDS } from "./penny/safe-to-spend";
import { COMING_UP_KINDS, LINK_EXIT_STATUSES, LINK_PURPOSES, REFRESH_FAILURE_REASONS, REFRESH_PLACES, SAFE_TO_SPEND_STATES } from "./safe-to-spend/drop-off-events";
import { PAYCHECK_ANSWERS } from "./safe-to-spend/income-questions";

// The tracking plan: every analytics event Cense sends, the question it
// answers, who owns it, the plan version it arrived in, and the only
// properties it may carry. `track()` in analytics.ts is the only way to send
// an event, and it rejects anything not described here. docs/analytics-events.md
// is generated from this file (npm run analytics:docs).
//
// Naming: snake_case, the object then a past-tense verb (quiz_completed), never
// built at runtime and never renamed; a changed meaning gets a new event. No
// email, name, income band, spending, denial history, credit limit or typed
// text in any property. Card ids are catalog ids, the same for every student.
//
// Business facts (an issuer click, an application, a sent reminder) are rows
// in Postgres first; the events below that copy them say which table holds the
// record. Events come from the browser through track() unless `sentFrom`
// says otherwise: the server sends its own through captureServer() in
// analytics-server.ts, because no browser is open when they happen (the daily
// reminder job, an email's unsubscribe link).

// Bump when an event or property is added, changed or removed.
export const TRACKING_PLAN_VERSION = 11;

const cardId = z.string().regex(/^[a-z0-9-]{1,100}$/);
const fitTier = z.enum(["likely_fit", "stretch", "not_yet"]);
// The kinds of reminder email (reminders.kind).
// Safe to spend v2.1 (Dec 7): which question about a payer, where it was
// shown, and which payroll cue in the bank led to it, so a cue that draws
// "No" answers can be tightened (Ben: "if we get a bunch of no answers, we
// need to edit"). Never the payer, an amount or a date.
const paycheckQuestion = z.enum(["confirm", "frequency"]);
const paycheckPlace = z.enum(["home", "your_money"]);
const cushionInfoPlace = z.enum(["home", "your_money", "how_it_adds_up"]);
export type CushionInfoPlace = z.infer<typeof cushionInfoPlace>;
const payrollCue = z.enum(["bank_line", "category", "both"]);
const reminderKind = z.enum(["statement_closing", "payment_due", "check_autopay", "reapply", "heard_back", "letter_check"]);
// The drop-off events (plan 11, Dec 9): what Plaid Link was opened for. The
// words come from lib/safe-to-spend/drop-off-events.ts. Never the bank.
const linkPurpose = z.enum(LINK_PURPOSES);

// The answer fields the quiz asks about, in order (a test keeps this in step
// with lib/quiz/questions.ts).
export const QUIZ_FIELDS = ["under21", "incomeBand", "student", "standing", "recentDenial", "canDeposit"] as const;

export type QuizField = (typeof QUIZ_FIELDS)[number];

type CatalogEntry = {
  question: string;
  owner: string;
  addedIn: number;
  properties: z.ZodObject;
  ledger?: string;
  // Left out for an event only the browser sends.
  sentFrom?: "server" | "browser and server";
};

export const EVENTS = {
  quiz_started: {
    question: "How many students begin the quiz?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({}),
  },
  quiz_step_completed: {
    question: "Where in the quiz do students stop? Read the last step each student reached.",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({
      step: z.int().min(1).max(QUIZ_FIELDS.length),
      field: z.enum(QUIZ_FIELDS),
      retake: z.boolean(),
    }),
  },
  quiz_completed: {
    question: "How many students finish the quiz, first time or retake?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({ retake: z.boolean() }),
  },
  recommendation_viewed: {
    question:
      "Which approval-fit tiers do students see, and how many options? tier and card_id are the top match's; card_id is null when no card fits yet. Plan 4 replaced has_alternative with option_count when the result went to three cards.",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({
      tier: fitTier,
      card_id: cardId.nullable(),
      // Cards shown, top match included: 0 when none fits, at most 3.
      option_count: z.int().min(0).max(3),
    }),
  },
  card_details_viewed: {
    question: "Which cards do visitors open, and are they signed in?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({ card_id: cardId, signed_in: z.boolean() }),
  },
  issuer_link_clicked: {
    question:
      "D24 number one and falsifier F1: did the student trust Cense enough to go to the issuer? Plan 6 added source: results is the top match on Your match, card_page the card's own page.",
    owner: "Ben",
    addedIn: 1,
    ledger: "issuer_clicks (the event uuid and click_id are the row id; source is not stored)",
    properties: z.strictObject({
      click_id: z.uuid(),
      card_id: cardId,
      link_type: z.enum(["preapproval", "apply"]),
      source: z.enum(["results", "card_page"]),
    }),
  },
  outcome_reported: {
    question:
      "D24 number two: what do students tell us happened? applied and didnt_apply come from the did-you-apply prompt, approved, denied and pending from marking a result.",
    owner: "Ben",
    addedIn: 1,
    ledger: "card_applications (applied, approved, denied); pending and didnt_apply are not stored",
    properties: z.strictObject({
      outcome: z.enum(["applied", "didnt_apply", "approved", "denied", "pending"]),
      source: z.enum(["did_you_apply", "mark_result"]),
    }),
  },
  denial_letter_answered: {
    question: "After a denial, do students know the reason yet, or think it was a mistake?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({ answer: z.enum(["knows_reason", "waiting_on_letter", "thinks_mistake"]) }),
  },
  denial_plan_viewed: {
    question: "How many denied students open the five-step plan?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({}),
  },
  card_added: {
    question: "How many students track a card Cense did not recommend?",
    owner: "Ben",
    addedIn: 1,
    properties: z.strictObject({ method: z.enum(["manual"]) }),
  },
  penny_question_asked: {
    question:
      "S34's cut rule: do students use Ask Penny, how (tapped or typed), and how often does Penny answer rather than decline or fail? Never the question's text.",
    owner: "Ben",
    addedIn: 2,
    properties: z.strictObject({
      // starter: on Learn; topic: on a topic page; suggestion: offered in the
      // chat; typed: asked in words; link: opened from anywhere else.
      source: z.enum(["starter", "topic", "suggestion", "typed", "link"]),
      // No outcome for a crisis: a crisis sends no event at all, because
      // reaching the 988 line is health data and students are identified.
      outcome: z.enum(["answered", "advice", "off_topic", "unknown", "limit", "unavailable", "offline", "signed_out"]),
      // The checked answer shown, the same id for every student. Plan 10
      // added Penny's two safe-to-spend explanations: safe-to-spend (from the
      // student's own numbers) and safe-to-spend-general.
      answer_id: z.enum([...PENNY_ANSWER_IDS, ...EXPLAINED_IDS]).optional(),
    }),
  },
  penny_unanswered_question_asked: {
    question:
      "Audit M3: which questions does Penny have no checked answer for, so we know which to write next? Sent with each typed question Penny answers with \"I don’t have a checked answer for that yet\" (penny_question_asked counts it too, as outcome unknown). A coarse topic from a few keywords, worked out in the browser; never the question's text, a word of it or an amount.",
    owner: "Ben",
    addedIn: 10,
    properties: z.strictObject({ topic: z.enum(QUESTION_TOPICS) }),
  },
  reminder_setup_saved: {
    question: "US-08: how many students with an approved card save payment reminders, and which of the two emails they keep on?",
    owner: "Ben",
    addedIn: 3,
    ledger: "card_applications (the days) and profiles (the settings)",
    properties: z.strictObject({ payment_due: z.boolean(), statement_closing: z.boolean() }),
  },
  reminder_sent: {
    question: "MVP2's headline: how many reminder emails go out, and of which kind? Sent by the daily job once an email is marked sent.",
    owner: "Ben",
    addedIn: 3,
    ledger: "reminders (sent_at; the event uuid is the row id)",
    sentFrom: "server",
    properties: z.strictObject({ kind: reminderKind }),
  },
  reminder_email_clicked: {
    question:
      "Do reminder emails bring students back? Counted when a signed-in student lands on Updates (Home for emails sent before Updates) from an email's Open Cense button. Email opens are not tracked.",
    owner: "Ben",
    addedIn: 3,
    properties: z.strictObject({ kind: reminderKind }),
  },
  reminder_payment_reported: {
    question: "US-08: do in-app reminders get acted on? Counted when a student taps I paid it (down) on a reminder card in Updates or on the follow-up screen.",
    owner: "Ben",
    addedIn: 4,
    ledger: "reminders (acted_at)",
    properties: z.strictObject({ kind: reminderKind, from: z.enum(["updates", "follow_up"]) }),
  },
  reminder_snooze_saved: {
    question: "US-08: which snooze times do students pick, and for which reminders? Decides whether the three times stay (Ben, Nov 3).",
    owner: "Ben",
    addedIn: 4,
    ledger: "reminders (snoozed_until)",
    properties: z.strictObject({ kind: reminderKind, choice: z.enum(["tomorrow", "in_2_days", "day_before_due"]) }),
  },
  reminder_dismissal_saved: {
    question: "US-08: how often do students dismiss a reminder for its billing cycle instead of snoozing it?",
    owner: "Ben",
    addedIn: 4,
    ledger: "reminders (dismissed_at)",
    properties: z.strictObject({ kind: reminderKind }),
  },
  reminder_settings_changed: {
    question: "Which reminder emails do students turn off or back on, and where: Reminder settings or an email's unsubscribe link?",
    owner: "Ben",
    addedIn: 3,
    ledger: "profiles (the settings)",
    sentFrom: "browser and server",
    properties: z.strictObject({
      setting: z.enum(["emails", "statement_closing", "payment_due", "check_autopay", "application_updates"]),
      on: z.boolean(),
      source: z.enum(["settings", "email_link"]),
    }),
  },
  your_money_viewed: {
    question: "US-12: do students open Your money from the safe-to-spend card, and which tab do they read: how today's number adds up, or the month's budget?",
    owner: "Ben",
    addedIn: 5,
    properties: z.strictObject({ tab: z.enum(["today", "this_month"]) }),
  },
  money_amount_saved: {
    question: "US-12: do students correct the numbers on Your money, and which kind of line? Never the amount or the category.",
    owner: "Ben",
    addedIn: 5,
    ledger: "bill_coverage and bank_links (Today), budget_amounts (This month)",
    properties: z.strictObject({
      tab: z.enum(["today", "this_month"]),
      line: z.enum(["bill", "set_aside", "income", "need", "want"]),
    }),
  },
  goal_saved: {
    question: "US-17: after Looks right, do students pick a goal, which one, and do they keep the amount Cense suggested? Never the amount or the name.",
    owner: "Ben",
    addedIn: 7,
    ledger: "goals",
    properties: z.strictObject({
      preset: z.enum(GOAL_PRESETS),
      // suggested: the amount Cense filled in, unchanged. typed: the student's own.
      amount: z.enum(["suggested", "typed"]),
      dated: z.boolean(),
    }),
  },
  goal_plan_saved: {
    question: "US-17: do students who pick a goal accept its plan (Accept plan on Your plan), so the set-aside changes safe to spend?",
    owner: "Ben",
    addedIn: 7,
    ledger: "bank_links.set_aside_cents",
    properties: z.strictObject({ preset: z.enum(GOAL_PRESETS) }),
  },
  next_step_viewed: {
    question: "Demo Day step 9: which next step does Home show students, and does it change as they act (the persona walk found Home never changed after setup)? The rule's id only.",
    owner: "Ben",
    addedIn: 8,
    properties: z.strictObject({ step: z.enum(NEXT_STEP_IDS) }),
  },
  next_step_clicked: {
    question: "Demo Day step 9: do students tap the next step Home shows, and which ones? The rule's id only.",
    owner: "Ben",
    addedIn: 8,
    properties: z.strictObject({ step: z.enum(NEXT_STEP_IDS) }),
  },
  bill_cushion_info_viewed: {
    question:
      "Safe to spend v2.1: do students open the bill cushion's \"i\" (what a bill cushion is, how it is built, why), and from where? Few opens with many cushions shown means the line alone is understood, or that the \"i\" is not found (Ben, Dec 8). Never an amount.",
    owner: "Ben",
    addedIn: 9,
    properties: z.strictObject({ place: cushionInfoPlace }),
  },
  paycheck_question_viewed: {
    question:
      "Safe to spend v2.1: how often is a student asked about a payer, Is this your paycheck? (confirm, after 2 deposits) or New job? How often are you paid? (frequency, after 1), where, and on which payroll cue? The denominator for the No rate: sent once per question a day on a device, wherever it is seen first (Dec 8), never per screen or visit. Never the payer or an amount.",
    owner: "Ben",
    addedIn: 9,
    properties: z.strictObject({ question: paycheckQuestion, place: paycheckPlace, cue: payrollCue }),
  },
  paycheck_question_answered: {
    question:
      "Safe to spend v2.1: what do students answer about a payer? A No to confirm is a false positive: past about 20% of the first 100 asks, the cue needs tightening (proposal, Dec 7). Never the payer or an amount.",
    owner: "Ben",
    addedIn: 9,
    ledger: "paycheck_answers",
    properties: z.strictObject({ question: paycheckQuestion, answer: z.enum(PAYCHECK_ANSWERS), place: paycheckPlace, cue: payrollCue }),
  },
  least_income_saved: {
    question:
      "Safe to spend v2.1: do students with no set payday answer the least they're sure to make, from where, and do they keep the lowest month Cense filled in, go lower or go higher (up to the average)? Never the amount.",
    owner: "Ben",
    addedIn: 9,
    ledger: "income_answers",
    properties: z.strictObject({
      source: z.enum(["reading", "budget_answers", "home"]),
      amount: z.enum(["lowest_month", "below_lowest", "above_lowest"]),
    }),
  },
  bank_link_started: {
    question:
      "Pilot funnel, step 1: how many students open Plaid Link, and what for: their first bank, another bank, or signing in again to a bank that asked (reconnect, Plaid's update mode)? Sent once each time Link is asked to open, and not again when it carries on after a bank's own sign-in page. Never the bank.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({ purpose: linkPurpose }),
  },
  bank_link_exited: {
    question:
      "Where do students leave Plaid Link without connecting? outcome: cancelled (the student closed it), failed (Plaid or the bank reported an error) or unavailable (Link never loaded). status is Plaid's own exit status, the Link screen the student was on (none when Plaid gave none, other for a status this list does not know). Never the bank, an error's message or anything typed.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({
      purpose: linkPurpose,
      outcome: z.enum(["cancelled", "failed", "unavailable"]),
      status: z.enum(LINK_EXIT_STATUSES),
    }),
  },
  bank_link_completed: {
    question:
      "Pilot funnel, step 2: of the students who open Plaid Link, how many end with a bank Cense can read? Sent once Cense has saved the new bank (first_bank, another_bank), or has read the bank again after the student signed in again (reconnect). A start with no exit and no completion: Cense refused the bank (already linked, no pilot room), or the student never came back from the bank's own sign-in page. Never the bank.",
    owner: "Ben",
    addedIn: 11,
    ledger: "bank_items (linked_at, for a new bank)",
    properties: z.strictObject({ purpose: linkPurpose }),
  },
  bank_reading_confirmed: {
    question:
      "Pilot funnel, step 3: after Cense reads the bank, how many students tap Looks right? Sent once per tap that goes on, whether or not the note for Home saved. Fix something, or leaving, sends nothing. Never what was found.",
    owner: "Ben",
    addedIn: 11,
    ledger: "profiles (budget_checked_at)",
    properties: z.strictObject({}),
  },
  safe_to_spend_viewed: {
    question:
      "Pilot funnel, step 4: what does Home's safe to spend card show: a number, the note that no account is counted (none_counted), Finish safe to spend (setup_unfinished), a bank that needs the student (reconnect_needed: sign in again; relink_needed: connect again), or the invitation to link (not_linked)? Sent each time Home shows the card, and again when what it shows changes. Never the amount, and never whether the number is $0 or why.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({ state: z.enum(SAFE_TO_SPEND_STATES) }),
  },
  how_it_adds_up_viewed: {
    question:
      "Pilot funnel, step 5: do students open How it adds up under the number, and where? Sent on each tap that opens it: not when it closes, and not when Home shows it already open. Never an amount.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({ place: z.enum(["home", "your_money"]) }),
  },
  bank_refresh_failed: {
    question:
      "How often does reading the bank again fail, where, and why? home is the automatic read when Home's numbers are over an hour old; your_money and accounts are a tap on Refresh, or the read right after signing in to the bank again. reason is one of Cense's own error words, no_answer when no answer came (offline, timed out), else other. Never the bank or an error's message.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({ place: z.enum(REFRESH_PLACES), reason: z.enum(REFRESH_FAILURE_REASONS) }),
  },
  coming_up_row_clicked: {
    question:
      "Pilot funnel, last step: do students tap into Coming up on Home, and which kind of row: a bill, a payday, a card's statement closing or a card's payment due? The kind only: never the row's name, amount or date.",
    owner: "Ben",
    addedIn: 11,
    properties: z.strictObject({ kind: z.enum(COMING_UP_KINDS) }),
  },
} satisfies Record<string, CatalogEntry>;

export type AnalyticsEvent = keyof typeof EVENTS;
export type EventProperties<E extends AnalyticsEvent> = z.infer<(typeof EVENTS)[E]["properties"]>;
// True for events that carry no properties (quiz_started), which may leave them out.
export type HasNoProperties<E extends AnalyticsEvent> = keyof (typeof EVENTS)[E]["properties"]["shape"] extends never ? true : false;

// Where an event may be sent from: track() refuses one only the server sends,
// captureServer() one only the browser sends.
export function sentFrom(event: AnalyticsEvent): { browser: boolean; server: boolean } {
  const entry: CatalogEntry = EVENTS[event];
  return { browser: entry.sentFrom !== "server", server: entry.sentFrom !== undefined };
}
