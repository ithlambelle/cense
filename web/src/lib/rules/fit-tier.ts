import type { z } from "zod";

import type { cardSchema, quizAnswersSchema, recommendationSchema } from "../api/schemas";
import { moneyAmount } from "../money";

// Fit Tier Rules. Gates, cautions and reasons retain the team's v1.4 rules.
// v1.5 changes the pick order: after goal, fees and security, a higher
// estimated year-one value (only when the student answered spending) comes
// before less required history. After a recent denial, less required history
// still comes before value, as in v1.4. See docs/student-card-matching.md.
// Always bump RULES_VERSION when changing these rules.
//
// v1.4 (Ben, 2026-11-26) changes one step of the v1.3 pick order (section 6,
// step 3): after a recent denial, secured and rebuilding cards go first only
// when the student's standing (Q4) is none, damaged or not sure. A student who
// already has a card or a loan is no longer steered to a secured card. For
// the same reason C2's reason drops "or starting with a secured card" for a
// student with limited or established credit. Gates, cautions, notes, tiers
// and every other reason are unchanged.
//
// v1.3 (Ben, 2026-11-07) keeps the v1.2 pick order (section 6) and adds one
// step at the very end, just before card ID: the higher estimated year-one
// value (lib/results/value.ts), only when the student answered the spending
// question, a card with no rewards data counting as 0. So value only orders
// cards the rules otherwise cannot tell apart. The result also lists every
// card that can be picked, in pick order (ranking), so the result screen can
// show the top three. Gates, cautions and tiers are unchanged.
// v1.3 also replaces v1.2's one likely fit line, the same on every card, with
// one that says why the card fits this student (whyItFits, below).
//
// v1.2 keeps the v1.1 gates, cautions and tiers. It changes four things:
// - Only cards with catalogRole "recommend" are tiered. Explore cards are for browsing.
// - A card whose history level is an estimate is tiered, and ranks below one
//   whose level the issuer publishes.
// - Reason text: G6 is built from the card's deposit, C1 mentions preapproval
//   only when the card has a preapproval link, C3 does not point a secured
//   card to a secured card, and C2 suggests a secured card.
// - The pick order (section 6): a recent denial favours secured or rebuilding
//   cards, published history before estimated, less history needed first, and
//   the build_credit goal favours a stated upgrade path.
// It also removes note N3 (tax ID), counts "not sure" as no history, and
// always asks Q6.
export const RULES_VERSION = "fit-rules v1.5";

type Card = z.infer<typeof cardSchema>;
type QuizAnswers = z.infer<typeof quizAnswersSchema>;

export type FitTier = z.infer<typeof recommendationSchema>["fitTier"];

// The smallest slice of a card the rules read. A full catalog card fits it.
export type RuleCard = Pick<
  Card,
  | "id"
  | "catalogRole"
  | "annualFeeCents"
  | "preapprovalUrl"
  | "historyNeeded"
  | "studentsOnly"
  | "secured"
  | "depositMinCents"
  | "depositMaxCents"
  | "okForRebuilding"
  | "runsCreditCheck"
  | "openToNewApplicants"
> & {
  conditions: Pick<Card["conditions"][number], "kind">[];
  eligibilityEvidence: { historyNeeded: Pick<Card["eligibilityEvidence"]["historyNeeded"], "basis"> };
};

export type RuleAnswers = Pick<
  QuizAnswers,
  "under21" | "incomeBand" | "student" | "standing" | "recentDenial" | "canDeposit" | "goal"
>;

// Answers the rules need before they can tier anything. Goal is optional.
export type AnswerKey = Exclude<keyof RuleAnswers, "goal">;
export type IncomeGateId = "G1" | "G2";
export type GateId = IncomeGateId | "G3" | "G5" | "G6";
export type CautionId = "C1" | "C2" | "C3";
export type NoteId = "N1" | "N2";

export type CardNote = { id: NoteId; text: string };

export type CardFit = {
  cardId: string;
  tier: FitTier;
  // Empty for likely_fit. One gate for not_yet. One or more cautions for stretch.
  ruleIds: (GateId | CautionId)[];
  reasons: string[];
  notes: CardNote[];
};

export type FitResult =
  | { status: "incomplete"; rulesVersion: string; missing: AnswerKey[] }
  | {
      status: "complete";
      rulesVersion: string;
      // Only recommend cards that are open to new applicants (G4) and have a
      // usable history level (rules, sections 3 and 4).
      cards: CardFit[];
      // Every card that can be picked (likely fit or stretch), best first, by
      // the pick order in section 6. Not yet cards are never in it.
      ranking: string[];
      // The first card in ranking, or null when there is none.
      recommendedCardId: string | null;
      // Set only when no card is recommended because of an income gate.
      noCardReason: { ruleId: IncomeGateId; reason: string } | null;
    };

const INCOME_GATE_REASONS: Record<IncomeGateId, string> = {
  // Money family puts into the student's own account regularly is the
  // student's income (Reg Z comments 51(b)(1)(i)-1.ii and -3.ii); bills a
  // parent pays directly are not (-3.iii). Ben, Dec 1.
  G1: "If you are under 21, card issuers have to see income or savings that are your own. Money family puts into your own account regularly counts; bills they pay for you don't. If you get regular deposits, change your income answer. This is a federal rule, not a judgment about you.",
  G2: "Issuers have to check that you can make payments, so they need to see some income or savings.",
};
const G3_REASON = "This card is only for students.";
const G5_REASON = "This card is built for people with a longer credit history than you have so far.";

// C1 says who sets the level: the issuer, or reviewers when the level is an
// estimate (Ben, Dec 1). Bank of America states no requirement for its
// student cards, so "The issuer says" was false for them.
const C1_REASON = "The issuer says this card is for people with a bit more credit history. It may still work.";
const C1_PREAPPROVAL_REASON =
  "The issuer says this card is for people with a bit more credit history. It may still work, so check preapproval first.";
const C1_ESTIMATE_REASON = "Reviewers say this card usually needs a bit more credit history. It may still work.";
const C1_ESTIMATE_PREAPPROVAL_REASON = "Reviewers say this card usually needs a bit more credit history. It may still work, so check preapproval first.";
const C2_REASON =
  "You were turned down recently. Applications close together can count against you. Waiting a few months, or starting with a secured card, gives you better odds.";
// v1.4: C2 for a student a recent denial does not steer to a secured card.
const C2_NO_SECURED_REASON =
  "You were turned down recently. Applications close together can count against you. Waiting a few months gives you better odds.";
const C3_REASON = "This card is not aimed at rebuilding credit.";
const C3_UNSECURED_REASON = "This card is not aimed at rebuilding credit. A secured card is the more reliable next step.";

// v1.2's only likely fit line. Since v1.3 it is the last resort of whyItFits.
const LIKELY_FIT_REASON = "You meet what the issuer says this card is for.";
const LIKELY_FIT_PREAPPROVAL_REASON = "You can check preapproval without affecting your credit.";
// "This card", not "this issuer": Bank of America and U.S. Bank have
// preapproval checks, just not for their secured cards (Dec 1).
const NO_PREAPPROVAL_NOTE = "This card has no preapproval check, so applying is the only way to find out.";
const NO_CREDIT_CHECK_NOTE = "This card has no credit check to apply.";

const CARD_LEVEL: Record<RuleCard["historyNeeded"], number> = {
  none: 0,
  limited: 1,
  established: 2,
  strong: 3,
};

// "damaged" counts as level 0 and also raises caution C3. "not_sure" counts as none.
const STUDENT_LEVEL: Record<NonNullable<RuleAnswers["standing"]>, number> = {
  none: 0,
  limited: 1,
  established: 2,
  damaged: 0,
  not_sure: 0,
};

const STANDINGS = Object.keys(STUDENT_LEVEL) as (keyof typeof STUDENT_LEVEL)[];

// Every income band, written as a record so the compiler flags a new band.
const INCOME_BAND_KNOWN: Record<NonNullable<RuleAnswers["incomeBand"]>, true> = {
  none: true,
  savings_only: true,
  under_5k: true,
  "5k_to_15k": true,
  over_15k: true,
};
const INCOME_BANDS = Object.keys(INCOME_BAND_KNOWN) as (keyof typeof INCOME_BAND_KNOWN)[];

// Every goal, written as a record so the compiler flags a new goal.
const GOAL_KNOWN: Record<NonNullable<RuleAnswers["goal"]>, true> = {
  build_credit: true,
  learn: true,
  other: true,
};
const GOALS = Object.keys(GOAL_KNOWN) as (keyof typeof GOAL_KNOWN)[];

// Only recommend cards are tiered, and only with a usable history level from
// the issuer, an estimate or a decision (rules, sections 3 and 4). A "silent"
// basis means there is no level. Explore cards stay in the catalog for browsing.
function canBeTiered(card: RuleCard): boolean {
  return (
    card.catalogRole === "recommend" &&
    Object.hasOwn(CARD_LEVEL, card.historyNeeded) &&
    card.eligibilityEvidence.historyNeeded.basis !== "silent"
  );
}

const TIER_RANK: Record<FitTier, number> = { likely_fit: 0, stretch: 1, not_yet: 2 };

type CompleteAnswers = Required<Omit<RuleAnswers, "goal">> & Pick<RuleAnswers, "goal">;

function needsDeposit(card: RuleCard): boolean {
  return card.depositMinCents > 0;
}

// G6 reason, built from the card's deposit (rules, section 5).
function depositReason(card: RuleCard): string {
  const min = card.depositMinCents;
  const max = card.depositMaxCents;
  let amount: string;
  if (max === null) amount = `at least ${moneyAmount(min)}`;
  else if (max === min) amount = moneyAmount(min);
  else amount = `${moneyAmount(min)} to ${moneyAmount(max)}`;
  return `This card needs a refundable deposit of ${amount} to open.`;
}

type AnswerCheck = { complete: CompleteAnswers } | { missing: AnswerKey[] };

// The one place that decides whether the answers are complete. Q1 to Q6 are
// always asked (rules, section 2). Goal is optional and never makes answers incomplete.
function checkAnswers(answers: RuleAnswers): AnswerCheck {
  // Callers should pass answers already checked against the schema. As a
  // second guard, a value the schema would reject (null, a wrong type, an
  // unknown choice) counts as missing, so it can never produce a likely fit.
  const under21 = typeof answers.under21 === "boolean" ? answers.under21 : undefined;
  const student = typeof answers.student === "boolean" ? answers.student : undefined;
  const recentDenial = typeof answers.recentDenial === "boolean" ? answers.recentDenial : undefined;
  const canDeposit = typeof answers.canDeposit === "boolean" ? answers.canDeposit : undefined;
  const incomeBand = INCOME_BANDS.find((band) => band === answers.incomeBand);
  const standing = STANDINGS.find((value) => value === answers.standing);
  const goal = GOALS.find((value) => value === answers.goal);
  if (
    under21 !== undefined &&
    incomeBand !== undefined &&
    student !== undefined &&
    standing !== undefined &&
    recentDenial !== undefined &&
    canDeposit !== undefined
  ) {
    return { complete: { under21, incomeBand, student, standing, recentDenial, canDeposit, goal } };
  }
  const missing: AnswerKey[] = [];
  if (under21 === undefined) missing.push("under21");
  if (incomeBand === undefined) missing.push("incomeBand");
  if (student === undefined) missing.push("student");
  if (standing === undefined) missing.push("standing");
  if (recentDenial === undefined) missing.push("recentDenial");
  if (canDeposit === undefined) missing.push("canDeposit");
  return { missing };
}

function incomeGate(answers: CompleteAnswers): IncomeGateId | null {
  if (answers.incomeBand !== "none") return null;
  return answers.under21 ? "G1" : "G2";
}

type GateResult = { id: GateId; reason: string };

function failedGate(answers: CompleteAnswers, card: RuleCard): GateResult | null {
  const income = incomeGate(answers);
  if (income) return { id: income, reason: INCOME_GATE_REASONS[income] };
  if (card.studentsOnly && !answers.student) return { id: "G3", reason: G3_REASON };
  if (CARD_LEVEL[card.historyNeeded] - STUDENT_LEVEL[answers.standing] >= 2) return { id: "G5", reason: G5_REASON };
  if (needsDeposit(card) && !answers.canDeposit) return { id: "G6", reason: depositReason(card) };
  return null;
}

// v1.4: the standings (Q4) for which a recent denial puts secured and
// rebuilding cards first
// (pick order step 3), and C2 suggests one. Written as a record so the compiler flags a new standing.
const DENIAL_PREFERS_SECURED: Record<CompleteAnswers["standing"], boolean> = {
  none: true,
  damaged: true,
  not_sure: true,
  limited: false,
  established: false,
};

const CAUTION_REASONS: Record<CautionId, (card: RuleCard, answers: CompleteAnswers) => string> = {
  C1: (card) => {
    if (hasPublishedHistory(card)) return card.preapprovalUrl === null ? C1_REASON : C1_PREAPPROVAL_REASON;
    return card.preapprovalUrl === null ? C1_ESTIMATE_REASON : C1_ESTIMATE_PREAPPROVAL_REASON;
  },
  C2: (_card, answers) => (DENIAL_PREFERS_SECURED[answers.standing] ? C2_REASON : C2_NO_SECURED_REASON),
  C3: (card) => (card.secured ? C3_REASON : C3_UNSECURED_REASON),
};

function cautions(answers: CompleteAnswers, card: RuleCard): CautionId[] {
  const found: CautionId[] = [];
  if (CARD_LEVEL[card.historyNeeded] - STUDENT_LEVEL[answers.standing] === 1) found.push("C1");
  if (answers.recentDenial) found.push("C2");
  if (answers.standing === "damaged" && !card.okForRebuilding) found.push("C3");
  return found;
}

// Notes N1 and N2 depend only on the card, never on the answers, so the card
// page shows the same notes as the result. This is their one source.
export function cardNotes(card: Pick<RuleCard, "runsCreditCheck" | "preapprovalUrl">): CardNote[] {
  const found: CardNote[] = [];
  if (card.runsCreditCheck && card.preapprovalUrl === null) found.push({ id: "N1", text: NO_PREAPPROVAL_NOTE });
  if (!card.runsCreditCheck) found.push({ id: "N2", text: NO_CREDIT_CHECK_NOTE });
  return found;
}

// Only a level the issuer itself publishes counts. An estimate or a team
// decision ranks below it (rules, section 6, step 4), and is never said to be
// what the card is made for. Silent never gets here.
function hasPublishedHistory(card: RuleCard): boolean {
  return card.eligibilityEvidence.historyNeeded.basis === "issuer";
}

// Why it fits (v1.3, Ben, 2026-11-07): the one line under "You're likely to be
// approved". In interviews a student said the result told her "why this card
// is great, but not why it would be good for me specifically". Each line puts
// one of the student's answers next to a fact about the card, and is used only
// when both are true. The first that applies wins, in this order:
// 1. Rebuilding: the student has missed payments and the card is for rebuilding.
// 2. Same history: the issuer publishes the card's history level, and it is
//    the student's own. "students" in place of "people" on a students-only card.
// 3. Students: a students-only card (gate G3 means the student is one).
// 4. Deposit: the student can put one down, and the most the card asks for is
//    within the quiz's limit.
// 5. Less history: the issuer's level is below the student's.
// 6. No credit check to apply.
// 7. Otherwise v1.2's line, LIKELY_FIT_REASON.
// A recent denial never gets here: caution C2 makes every card a stretch.
const REBUILDING_LINE = "Made for rebuilding credit, which fits where you are.";

type HistoryStanding = Exclude<keyof typeof STUDENT_LEVEL, "damaged">;

// Written as a record so the compiler flags a new standing. "Not sure" never
// says the student has no history: the rules only count it as none.
const SAME_HISTORY_LINES: Record<HistoryStanding, { people: string; students: string }> = {
  none: {
    people: "Made for people starting with no credit history, like you.",
    students: "Made for students starting with no credit history, like you.",
  },
  not_sure: {
    people: "Made for people with no credit history, so you don’t need one.",
    students: "Made for students with no credit history, so you don’t need one.",
  },
  limited: {
    people: "Made for people with a little credit history, like you.",
    students: "Made for students with a little credit history, like you.",
  },
  established: {
    people: "Made for people with an established credit history, like you.",
    students: "Made for students with an established credit history, like you.",
  },
};

const STUDENTS_LINE = "Made for students, like you.";
// Not "refundable": some issuers do not say so (lib/cards/deposit.ts).
const DEPOSIT_LINE = "You can put down the deposit it needs.";
const LESS_HISTORY_LINE = "It asks for less credit history than you already have.";
const NO_CREDIT_CHECK_LINE = "It doesn’t check your credit to apply.";

// The most question 6 asks about: "Could you put down a refundable deposit of
// up to $200?" (lib/quiz/questions.ts).
export const QUIZ_DEPOSIT_LIMIT_CENTS = 20_000;

// The most the card can ask for: the top of its range, or its minimum when
// there is no top ("at least $200" asks for $200).
function largestDeposit(card: RuleCard): number {
  return card.depositMaxCents ?? card.depositMinCents;
}

function sameHistoryLine(standing: CompleteAnswers["standing"], card: RuleCard): string | null {
  if (standing === "damaged" || !hasPublishedHistory(card)) return null;
  if (CARD_LEVEL[card.historyNeeded] !== STUDENT_LEVEL[standing]) return null;
  const lines = SAME_HISTORY_LINES[standing];
  return card.studentsOnly ? lines.students : lines.people;
}

function whyItFits(answers: CompleteAnswers, card: RuleCard): string {
  if (answers.standing === "damaged" && card.okForRebuilding) return REBUILDING_LINE;
  const sameHistory = sameHistoryLine(answers.standing, card);
  if (sameHistory) return sameHistory;
  if (card.studentsOnly) return STUDENTS_LINE;
  if (needsDeposit(card) && answers.canDeposit && largestDeposit(card) <= QUIZ_DEPOSIT_LIMIT_CENTS) return DEPOSIT_LINE;
  if (hasPublishedHistory(card) && CARD_LEVEL[card.historyNeeded] < STUDENT_LEVEL[answers.standing]) return LESS_HISTORY_LINE;
  if (!card.runsCreditCheck) return NO_CREDIT_CHECK_LINE;
  return LIKELY_FIT_REASON;
}

function likelyFitReasons(answers: CompleteAnswers, card: RuleCard): string[] {
  const why = whyItFits(answers, card);
  return card.preapprovalUrl === null ? [why] : [why, LIKELY_FIT_PREAPPROVAL_REASON];
}

function fitForCard(answers: CompleteAnswers, card: RuleCard): CardFit {
  const base = { cardId: card.id, notes: cardNotes(card) };
  const gate = failedGate(answers, card);
  if (gate) {
    return { ...base, tier: "not_yet", ruleIds: [gate.id], reasons: [gate.reason] };
  }
  const found = cautions(answers, card);
  if (found.length > 0) {
    return { ...base, tier: "stretch", ruleIds: found, reasons: found.map((id) => CAUTION_REASONS[id](card, answers)) };
  }
  return { ...base, tier: "likely_fit", ruleIds: [], reasons: likelyFitReasons(answers, card) };
}

type Candidate = { card: RuleCard; fit: CardFit };

function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

// true sorts first.
function preferTrue(a: boolean, b: boolean): number {
  if (a === b) return 0;
  return a ? -1 : 1;
}

// Whether a turned-down student with this standing is pointed to a secured
// card (v1.4). The denial plan asks the same, so it never offers a secured card
// the student's result would not show first.
export function denialPrefersSecured(standing: CompleteAnswers["standing"]): boolean {
  return DENIAL_PREFERS_SECURED[standing];
}

function suitsRecentDenial(card: RuleCard): boolean {
  return card.secured || card.okForRebuilding;
}

function statesUpgradePath(card: RuleCard): boolean {
  return card.conditions.some((condition) => condition.kind === "graduation_review");
}

// Estimated year-one value in cents by card ID, from lib/results/value.ts.
// Null when the student did not answer the spending question: then value
// plays no part in the order. A card missing from it counts as 0.
export type YearOneValues = Readonly<Record<string, number>> | null;

// v1.5 pick order. Students-only cards require student status (G3).
// Spending value precedes the history fallback; card ID breaks the last tie.
function compareForPick(answers: CompleteAnswers, values: YearOneValues) {
  return (a: Candidate, b: Candidate): number => {
    // Not yet cards are filtered out before this runs, so the tier step never
    // decides anything the cautions step would not. It stays to mirror the rules.
    if (a.fit.tier !== b.fit.tier) return TIER_RANK[a.fit.tier] - TIER_RANK[b.fit.tier];
    if (a.fit.ruleIds.length !== b.fit.ruleIds.length) return a.fit.ruleIds.length - b.fit.ruleIds.length;
    // v1.4: only for a student with no credit, damaged credit or not sure.
    if (answers.recentDenial && DENIAL_PREFERS_SECURED[answers.standing]) {
      const denial = preferTrue(suitsRecentDenial(a.card), suitsRecentDenial(b.card));
      if (denial !== 0) return denial;
    }
    const published = preferTrue(hasPublishedHistory(a.card), hasPublishedHistory(b.card));
    if (published !== 0) return published;
    const studentCard = preferTrue(a.card.studentsOnly, b.card.studentsOnly);
    if (studentCard !== 0) return studentCard;
    if (answers.goal === "build_credit") {
      const upgrade = preferTrue(statesUpgradePath(a.card), statesUpgradePath(b.card));
      if (upgrade !== 0) return upgrade;
    }
    const noFee = preferTrue(a.card.annualFeeCents === 0, b.card.annualFeeCents === 0);
    if (noFee !== 0) return noFee;
    const unsecured = preferTrue(!a.card.secured, !b.card.secured);
    if (unsecured !== 0) return unsecured;
    // v1.5: after a recent denial, less required history still comes before value.
    const history = CARD_LEVEL[a.card.historyNeeded] - CARD_LEVEL[b.card.historyNeeded];
    if (answers.recentDenial && history !== 0) return history;
    // v1.3: higher estimated year-one value, only when the student answered spending.
    if (values) {
      const value = (values[b.card.id] ?? 0) - (values[a.card.id] ?? 0);
      if (value !== 0) return value;
    }
    // Otherwise history breaks a tie on value.
    if (history !== 0) return history;
    return compareIds(a.card.id, b.card.id);
  };
}

// fits[i] is the fit for tierable[i], so the two are ranked as pairs.
function rankCards(answers: CompleteAnswers, tierable: RuleCard[], fits: CardFit[], values: YearOneValues): string[] {
  const candidates: Candidate[] = tierable
    .map((card, index) => ({ card, fit: fits[index] }))
    .filter((entry) => entry.fit.tier !== "not_yet");
  return candidates.sort(compareForPick(answers, values)).map((entry) => entry.card.id);
}

export function evaluateFit(answers: RuleAnswers, cards: RuleCard[], values: YearOneValues = null): FitResult {
  const check = checkAnswers(answers);
  if ("missing" in check) {
    return { status: "incomplete", rulesVersion: RULES_VERSION, missing: check.missing };
  }
  const complete = check.complete;

  // G4: a card closed to new applicants is not shown at all, so it is dropped
  // first, along with explore cards and any card that cannot be tiered.
  const tierable = cards.filter((card) => card.openToNewApplicants && canBeTiered(card));
  const fits = tierable.map((card) => fitForCard(complete, card));
  const ranking = rankCards(complete, tierable, fits, values);
  const income = incomeGate(complete);
  return {
    status: "complete",
    rulesVersion: RULES_VERSION,
    cards: fits,
    ranking,
    recommendedCardId: ranking[0] ?? null,
    // An income gate fails every card, so then there is never a recommendation.
    noCardReason: income ? { ruleId: income, reason: INCOME_GATE_REASONS[income] } : null,
  };
}
