import { describe, expect, it } from "vitest";

import { listCards } from "../cards/catalog";
import { moneyAmount } from "../money";
import { QUESTIONS } from "../quiz/questions";
import { denialPrefersSecured, evaluateFit, QUIZ_DEPOSIT_LIMIT_CENTS, RULES_VERSION } from "./fit-tier";
import type { FitResult, RuleAnswers, RuleCard, YearOneValues } from "./fit-tier";
import {
  ALL_RULE_ANSWERS,
  card,
  CORE_STUDENT,
  PREAPPROVAL,
  SECTION_7_CARDS,
  SECTION_7_STUDENTS,
  withoutReferralData,
  withRandomReferralData,
} from "./fit-tier.fixtures";

type CompleteResult = Extract<FitResult, { status: "complete" }>;

function complete(result: FitResult): CompleteResult {
  if (result.status !== "complete") {
    throw new Error(`expected a complete result, got missing: ${result.missing.join(", ")}`);
  }
  return result;
}

function fitOf(answers: RuleAnswers, rule: RuleCard) {
  return complete(evaluateFit(answers, [rule])).cards[0];
}

function pick(answers: RuleAnswers, cards: RuleCard[], values: YearOneValues = null) {
  return complete(evaluateFit(answers, cards, values)).recommendedCardId;
}

// The table in section 7 of "Fit Tier Rules v1.2", copied cell by cell. v1.3
// keeps it: it only adds a last tie-breaker, used when spending is answered.
// v1.4 adds case 9 below the table, worked out here from the gates and
// cautions, which v1.4 leaves unchanged.
// Rows are students 1 to 9, columns are the cards in SECTION_7_CARDS order.
// A cell is the tier followed by the rule IDs that fired.
const L = "likely_fit";
// The four Bank of America student cards (columns 5 to 8) need established history.
const BOFA = (cell: string) => Array<string>(4).fill(cell);
const SECTION_7_TABLE: string[][] = [
  [L, L, "stretch C1", "stretch C1", ...BOFA("not_yet G5"), L, "stretch C1", L, L, L],
  Array(13).fill("not_yet G1"),
  [L, L, "stretch C1", "stretch C1", ...BOFA("not_yet G5"), L, "stretch C1", L, L, L],
  [L, L, L, L, ...BOFA("stretch C1"), L, L, L, L, L],
  [...Array(8).fill("not_yet G3"), L, L, L, L, L],
  ["stretch C2", "stretch C2", "stretch C1 C2", "stretch C1 C2", ...BOFA("not_yet G5"), "stretch C2", "stretch C1 C2", "stretch C2", "stretch C2", "stretch C2"],
  ["stretch C3", "stretch C3", "stretch C1 C3", "stretch C1 C3", ...BOFA("not_yet G5"), "stretch C3", "stretch C1 C3", L, L, L],
  [L, L, "stretch C1", "stretch C1", ...BOFA("not_yet G5"), L, "stretch C1", "not_yet G6", "not_yet G6", L],
  // 9 (v1.4): case 4's tiers, each with C2 added.
  [...Array(4).fill("stretch C2"), ...BOFA("stretch C1 C2"), ...Array(5).fill("stretch C2")],
];

// The recommended card for each student in section 7.
const SECTION_7_PICKS: (string | null)[] = [
  "discover-it-student-cash-back",
  null,
  "discover-it-student-cash-back",
  "discover-it-student-cash-back",
  "chase-freedom-rise",
  "capital-one-platinum-secured",
  "capital-one-platinum-secured",
  "discover-it-student-cash-back",
  // v1.4: the recent-denial step no longer applies to a limited standing, so
  // the pick follows steps 4 onward and is not a secured card.
  "discover-it-student-cash-back",
];

describe("fit tier rules: section 7 table", () => {
  it("has one row per student and one cell per card", () => {
    expect(SECTION_7_TABLE).toHaveLength(SECTION_7_STUDENTS.length);
    for (const row of SECTION_7_TABLE) expect(row).toHaveLength(SECTION_7_CARDS.length);
  });

  SECTION_7_STUDENTS.forEach((student, row) => {
    it(`matches the table for student ${student.name}`, () => {
      const result = complete(evaluateFit(student.answers, SECTION_7_CARDS));
      const cells = result.cards.map((fit) => [fit.tier, ...fit.ruleIds].join(" "));
      expect(result.cards.map((fit) => fit.cardId)).toEqual(SECTION_7_CARDS.map((rule) => rule.id));
      expect(cells).toEqual(SECTION_7_TABLE[row]);
    });

    it(`recommends the table's card for student ${student.name}`, () => {
      expect(pick(student.answers, SECTION_7_CARDS)).toBe(SECTION_7_PICKS[row]);
    });
  });

  it("gives every result the rules version", () => {
    expect(RULES_VERSION).toBe("fit-rules v1.5");
    expect(evaluateFit(CORE_STUDENT, SECTION_7_CARDS).rulesVersion).toBe("fit-rules v1.5");
  });
});

describe("fit tier rules: which cards are tiered", () => {
  it("leaves out explore cards", () => {
    const result = complete(evaluateFit(CORE_STUDENT, [card("a"), card("b", "none", { catalogRole: "explore" })]));
    expect(result.cards.map((fit) => fit.cardId)).toEqual(["a"]);
  });

  it("leaves out a card closed to new applicants (G4)", () => {
    const result = complete(evaluateFit(CORE_STUDENT, [card("closed", "none", { openToNewApplicants: false }), card("open")]));
    expect(result.cards.map((fit) => fit.cardId)).toEqual(["open"]);
  });

  it.each(["constructor", "__proto__", "toString", "", "unknown"])(
    "leaves out a card whose history level is not a real level: %s",
    (level) => {
      const odd = card("odd", level as RuleCard["historyNeeded"]);
      expect(complete(evaluateFit(CORE_STUDENT, [odd])).cards).toEqual([]);
    },
  );

  it("leaves out a card whose history level is silent, because it has no level", () => {
    expect(complete(evaluateFit(CORE_STUDENT, [card("silent", "none", { historyBasis: "silent" })])).cards).toEqual([]);
  });

  it("tiers a card whose history level is an estimate", () => {
    expect(fitOf(CORE_STUDENT, card("est", "none", { historyBasis: "estimate" })).tier).toBe("likely_fit");
  });
});

describe("fit tier rules: answers", () => {
  it.each(["under21", "incomeBand", "student", "standing", "recentDenial", "canDeposit"] as const)(
    "reports a missing %s",
    (key) => {
      const answers: RuleAnswers = { ...CORE_STUDENT };
      delete answers[key];
      expect(evaluateFit(answers, SECTION_7_CARDS)).toEqual({
        status: "incomplete", rulesVersion: RULES_VERSION, missing: [key],
      });
    },
  );

  it("always needs the deposit answer, even with no deposit card in play", () => {
    const answers: RuleAnswers = { ...CORE_STUDENT };
    delete answers.canDeposit;
    expect(evaluateFit(answers, [card("plain")])).toMatchObject({ status: "incomplete", missing: ["canDeposit"] });
  });

  it("lists every missing answer in a fixed order", () => {
    expect(evaluateFit({}, SECTION_7_CARDS)).toMatchObject({
      status: "incomplete",
      missing: ["under21", "incomeBand", "student", "standing", "recentDenial", "canDeposit"],
    });
  });

  it("does not need a goal", () => {
    expect(evaluateFit(CORE_STUDENT, SECTION_7_CARDS).status).toBe("complete");
  });

  it("counts not sure as no credit history", () => {
    const notSure = { ...CORE_STUDENT, standing: "not_sure" } as const;
    // Same tiers, rules and order. Only the likely fit line differs (v1.3):
    // it never tells a student who is not sure that they have no history.
    const tiers = (answers: RuleAnswers) => {
      const result = complete(evaluateFit(answers, SECTION_7_CARDS));
      return { ranking: result.ranking, cells: result.cards.map(({ cardId, tier, ruleIds }) => ({ cardId, tier, ruleIds })) };
    };
    expect(tiers(notSure)).toEqual(tiers(CORE_STUDENT));
  });
});

describe("fit tier rules: gates", () => {
  it("G1 fails every card for a student under 21 with no income or savings", () => {
    const result = complete(evaluateFit({ ...CORE_STUDENT, incomeBand: "none" }, SECTION_7_CARDS));
    expect(new Set(result.cards.map((fit) => fit.ruleIds[0]))).toEqual(new Set(["G1"]));
    expect(result.recommendedCardId).toBeNull();
    expect(result.noCardReason?.ruleId).toBe("G1");
  });

  it("G2 fails every card for someone 21 or over with no income or savings", () => {
    const result = complete(evaluateFit({ ...CORE_STUDENT, under21: false, incomeBand: "none" }, [card("a")]));
    expect(result.cards[0].ruleIds).toEqual(["G2"]);
    expect(result.noCardReason).toEqual({
      ruleId: "G2",
      reason: "Issuers have to check that you can make payments, so they need to see some income or savings.",
    });
  });

  it("sets no income reason when cards fail for other reasons", () => {
    const result = complete(evaluateFit({ ...CORE_STUDENT, student: false }, [card("s", "none", { studentsOnly: true })]));
    expect(result.recommendedCardId).toBeNull();
    expect(result.noCardReason).toBeNull();
  });

  it("G3 keeps a students-only card from someone who is not a student", () => {
    const fit = fitOf({ ...CORE_STUDENT, student: false }, card("s", "none", { studentsOnly: true }));
    expect(fit.ruleIds).toEqual(["G3"]);
    expect(fit.reasons).toEqual(["This card is only for students."]);
  });

  it("G5 fires at two or more levels above the student, not at one", () => {
    expect(fitOf(CORE_STUDENT, card("e", "established")).ruleIds).toEqual(["G5"]);
    expect(fitOf(CORE_STUDENT, card("s", "strong")).ruleIds).toEqual(["G5"]);
    expect(fitOf(CORE_STUDENT, card("l", "limited")).ruleIds).toEqual(["C1"]);
  });

  it("checks the gates in order", () => {
    const hard = card("hard", "strong", { studentsOnly: true, depositMinCents: 4900, depositMaxCents: 20000, secured: true });
    expect(fitOf({ ...CORE_STUDENT, incomeBand: "none", student: false, canDeposit: false }, hard).ruleIds).toEqual(["G1"]);
    expect(fitOf({ ...CORE_STUDENT, student: false, canDeposit: false }, hard).ruleIds).toEqual(["G3"]);
    expect(fitOf({ ...CORE_STUDENT, canDeposit: false }, hard).ruleIds).toEqual(["G5"]);
  });

  it.each([
    [4900, 20000, "This card needs a refundable deposit of $49 to $200 to open."],
    [30000, 30000, "This card needs a refundable deposit of $300 to open."],
    [20000, null, "This card needs a refundable deposit of at least $200 to open."],
    [4950, 500000, "This card needs a refundable deposit of $49.50 to $5,000 to open."],
  ])("G6 states the card's own deposit: %i to %s", (min, max, reason) => {
    const secured = card("sec", "none", { secured: true, depositMinCents: min, depositMaxCents: max });
    const fit = fitOf({ ...CORE_STUDENT, canDeposit: false }, secured);
    expect(fit.ruleIds).toEqual(["G6"]);
    expect(fit.reasons).toEqual([reason]);
  });

  it("G6 never applies to a secured card with no minimum deposit", () => {
    const chime = card("chime", "none", { secured: true, depositMinCents: 0, runsCreditCheck: false });
    expect(fitOf({ ...CORE_STUDENT, canDeposit: false }, chime).tier).toBe("likely_fit");
  });
});

describe("fit tier rules: cautions and their reasons", () => {
  it("C1 suggests preapproval only when the card has a preapproval link", () => {
    expect(fitOf(CORE_STUDENT, card("with", "limited", { preapprovalUrl: PREAPPROVAL })).reasons).toEqual([
      "The issuer says this card is for people with a bit more credit history. It may still work, so check preapproval first.",
    ]);
    expect(fitOf(CORE_STUDENT, card("without", "limited")).reasons).toEqual([
      "The issuer says this card is for people with a bit more credit history. It may still work.",
    ]);
  });

  it("C1 says reviewers, not the issuer, when the card's history level is an estimate", () => {
    const estimate = { historyBasis: "estimate" as const };
    expect(fitOf(CORE_STUDENT, card("est-with", "limited", { ...estimate, preapprovalUrl: PREAPPROVAL })).reasons).toEqual([
      "Reviewers say this card usually needs a bit more credit history. It may still work, so check preapproval first.",
    ]);
    expect(fitOf(CORE_STUDENT, card("est-without", "limited", estimate)).reasons).toEqual(["Reviewers say this card usually needs a bit more credit history. It may still work."]);
  });

  it("never tells a student the issuer set a level that is only an estimate", () => {
    const limited = { ...CORE_STUDENT, standing: "limited" as const };
    for (const bofa of SECTION_7_CARDS.filter((entry) => entry.id.startsWith("bofa-"))) {
      expect(bofa.eligibilityEvidence.historyNeeded.basis).toBe("estimate");
      const fit = fitOf(limited, bofa);
      expect(fit.ruleIds).toContain("C1");
      expect(fit.reasons.join(" ")).not.toMatch(/issuer says/i);
    }
  });

  it.each(["none", "not_sure"] as const)("C2 suggests waiting or a secured card to a student whose standing is %s", (standing) => {
    expect(fitOf({ ...CORE_STUDENT, standing, recentDenial: true }, card("a")).reasons).toEqual([
      "You were turned down recently. Applications close together can count against you. Waiting a few months, or starting with a secured card, gives you better odds.",
    ]);
  });

  it("C2 suggests a secured card to a damaged standing too, before C3", () => {
    const fit = fitOf({ ...CORE_STUDENT, standing: "damaged", recentDenial: true }, card("a"));
    expect(fit.reasons[0]).toContain("or starting with a secured card");
  });

  // v1.4: step 3 no longer steers these students to a secured card, so C2 does not either.
  it.each(["limited", "established"] as const)("C2 suggests only waiting to a student whose standing is %s (v1.4)", (standing) => {
    expect(fitOf({ ...CORE_STUDENT, standing, recentDenial: true }, card("a", standing)).reasons).toEqual([
      "You were turned down recently. Applications close together can count against you. Waiting a few months gives you better odds.",
    ]);
  });

  it("C3 does not point a secured card to a secured card", () => {
    const damaged = { ...CORE_STUDENT, standing: "damaged" } as const;
    expect(fitOf(damaged, card("unsecured")).reasons).toEqual([
      "This card is not aimed at rebuilding credit. A secured card is the more reliable next step.",
    ]);
    const securedNotRebuilding = card("sec", "none", { secured: true, depositMinCents: 4900, depositMaxCents: 20000 });
    expect(fitOf(damaged, securedNotRebuilding).reasons).toEqual(["This card is not aimed at rebuilding credit."]);
  });

  it("C3 does not fire on a card for rebuilding", () => {
    expect(fitOf({ ...CORE_STUDENT, standing: "damaged" }, card("r", "none", { okForRebuilding: true })).tier).toBe("likely_fit");
  });

  it("lists cautions in C1, C2, C3 order", () => {
    const fit = fitOf({ ...CORE_STUDENT, standing: "damaged", recentDenial: true }, card("l", "limited"));
    expect(fit.ruleIds).toEqual(["C1", "C2", "C3"]);
    expect(fit.reasons).toHaveLength(3);
  });

  it("gives a likely fit why it fits, then preapproval only when there is a link", () => {
    expect(fitOf(CORE_STUDENT, card("a", "none", { preapprovalUrl: PREAPPROVAL })).reasons).toEqual([
      "Made for people starting with no credit history, like you.",
      "You can check preapproval without affecting your credit.",
    ]);
    expect(fitOf(CORE_STUDENT, card("b")).reasons).toEqual(["Made for people starting with no credit history, like you."]);
  });
});

// v1.3, "Why it fits": the first line whose test is true, in this order.
describe("fit tier rules: why a likely fit fits (v1.3)", () => {
  const FALLBACK = "You meet what the issuer says this card is for.";
  const damaged = { ...CORE_STUDENT, standing: "damaged" } as const;
  const notSure = { ...CORE_STUDENT, standing: "not_sure" } as const;
  const limited = { ...CORE_STUDENT, standing: "limited" } as const;
  const established = { ...CORE_STUDENT, standing: "established" } as const;
  const deposit = { secured: true, depositMinCents: 4900, depositMaxCents: 20000 };
  const why = (answers: RuleAnswers, rule: RuleCard) => {
    const fit = fitOf(answers, rule);
    expect(fit.tier).toBe("likely_fit");
    return fit.reasons[0];
  };

  it("1. rebuilding, for missed payments and a card for rebuilding, before every other line", () => {
    const line = "Made for rebuilding credit, which fits where you are.";
    expect(why(damaged, card("r", "none", { okForRebuilding: true }))).toBe(line);
    // Before students-only (3), the deposit (4) and no credit check (6).
    expect(why(damaged, card("r", "none", { okForRebuilding: true, studentsOnly: true, ...deposit, runsCreditCheck: false }))).toBe(line);
    // Never for a student without missed payments, even on a card for rebuilding.
    expect(why(CORE_STUDENT, card("r", "none", { okForRebuilding: true }))).not.toBe(line);
  });

  it("2. same history: the issuer's level is the student's own, said in their words", () => {
    expect(why(CORE_STUDENT, card("a", "none"))).toBe("Made for people starting with no credit history, like you.");
    expect(why(CORE_STUDENT, card("s", "none", { studentsOnly: true }))).toBe("Made for students starting with no credit history, like you.");
    expect(why(limited, card("a", "limited"))).toBe("Made for people with a little credit history, like you.");
    expect(why(limited, card("s", "limited", { studentsOnly: true }))).toBe("Made for students with a little credit history, like you.");
    expect(why(established, card("a", "established"))).toBe("Made for people with an established credit history, like you.");
    expect(why(established, card("s", "established", { studentsOnly: true }))).toBe(
      "Made for students with an established credit history, like you.",
    );
  });

  it("2. never tells a student who is not sure that they have no history", () => {
    expect(why(notSure, card("a", "none"))).toBe("Made for people with no credit history, so you don’t need one.");
    expect(why(notSure, card("s", "none", { studentsOnly: true }))).toBe("Made for students with no credit history, so you don’t need one.");
  });

  it("2. only for a level the issuer publishes, never an estimate or a decision", () => {
    expect(why(CORE_STUDENT, card("e", "none", { historyBasis: "estimate" }))).toBe(FALLBACK);
    expect(why(CORE_STUDENT, card("d", "none", { historyBasis: "decision" }))).toBe(FALLBACK);
  });

  it("2. same history before students-only (3), the deposit (4) and no credit check (6)", () => {
    expect(why(limited, card("s", "limited", { studentsOnly: true }))).not.toBe("Made for students, like you.");
    expect(why(CORE_STUDENT, card("sec", "none", deposit))).toBe("Made for people starting with no credit history, like you.");
    expect(why(CORE_STUDENT, card("c", "none", { runsCreditCheck: false }))).toBe("Made for people starting with no credit history, like you.");
  });

  it("3. students-only, when the history is not a published match, before the deposit (4)", () => {
    const line = "Made for students, like you.";
    expect(why(limited, card("s", "none", { studentsOnly: true }))).toBe(line);
    // Bank of America's student cards: an estimated level, so only this line.
    expect(why(established, card("bofa", "established", { studentsOnly: true, historyBasis: "estimate" }))).toBe(line);
    expect(why(limited, card("s", "none", { studentsOnly: true, ...deposit }))).toBe(line);
  });

  it("4. the deposit, when the student can put down the most the card asks for, before less history (5)", () => {
    const line = "You can put down the deposit it needs.";
    expect(why(limited, card("sec", "none", deposit))).toBe(line);
    // "At least $200" asks for $200, within the quiz's "up to $200".
    expect(why(limited, card("sec", "none", { secured: true, depositMinCents: 20000, depositMaxCents: null }))).toBe(line);
    // Past the quiz's $200, the student never said they could.
    const less = "It asks for less credit history than you already have.";
    expect(why(limited, card("sec", "none", { secured: true, depositMinCents: 4900, depositMaxCents: 30000 }))).toBe(less);
    expect(why(limited, card("sec", "none", { secured: true, depositMinCents: 30000, depositMaxCents: null }))).toBe(less);
    // A secured card with no deposit (the Chime Card) asks for none.
    expect(why(limited, card("chime", "none", { secured: true, depositMinCents: 0 }))).toBe(less);
  });

  it("keeps the deposit line within question 6's limit", () => {
    const question = QUESTIONS.find((entry) => entry.field === "canDeposit");
    expect(question?.title).toContain(`up to ${moneyAmount(QUIZ_DEPOSIT_LIMIT_CENTS)}?`);
  });

  it("5. less history, for a published level below the student's, before no credit check (6)", () => {
    const line = "It asks for less credit history than you already have.";
    expect(why(limited, card("a", "none"))).toBe(line);
    expect(why(established, card("a", "limited"))).toBe(line);
    expect(why(limited, card("c", "none", { runsCreditCheck: false }))).toBe(line);
    // An estimated level is never said to ask for less.
    expect(why(limited, card("e", "none", { historyBasis: "estimate" }))).toBe(FALLBACK);
  });

  it("6. no credit check, when nothing above applies", () => {
    expect(why(CORE_STUDENT, card("c", "none", { historyBasis: "estimate", runsCreditCheck: false }))).toBe(
      "It doesn’t check your credit to apply.",
    );
  });

  it("7. v1.2's line only when nothing specific applies", () => {
    expect(why(CORE_STUDENT, card("e", "none", { historyBasis: "estimate" }))).toBe(FALLBACK);
  });

  it("leaves every stretch and not yet reason as it was", () => {
    expect(fitOf(limited, card("l", "established")).reasons).toEqual([
      "The issuer says this card is for people with a bit more credit history. It may still work.",
    ]);
    expect(fitOf({ ...CORE_STUDENT, student: false }, card("s", "none", { studentsOnly: true })).reasons).toEqual([
      "This card is only for students.",
    ]);
  });

  it("gives each likely fit in the section 7 table the line for that student", () => {
    const lines = (answers: RuleAnswers) =>
      Object.fromEntries(
        complete(evaluateFit(answers, SECTION_7_CARDS)).cards
          .filter((fit) => fit.tier === "likely_fit")
          .map((fit) => [fit.cardId, fit.reasons[0]]),
      );
    const none = "Made for people starting with no credit history, like you.";
    const noneStudents = "Made for students starting with no credit history, like you.";
    const little = "Made for people with a little credit history, like you.";
    const littleStudents = "Made for students with a little credit history, like you.";
    const students = "Made for students, like you.";
    const depositLine = "You can put down the deposit it needs.";
    const less = "It asks for less credit history than you already have.";
    const rebuilding = "Made for rebuilding credit, which fits where you are.";
    // Student 1: no history.
    expect(lines(CORE_STUDENT)).toEqual({
      "discover-it-student-cash-back": noneStudents,
      "discover-it-student-chrome": noneStudents,
      "chase-freedom-rise": none,
      "capital-one-platinum-secured": none,
      "discover-it-secured-cash-back": none,
      "chime-card": none,
    });
    // Student 4: an authorized user, so a little history.
    expect(lines(limited)).toEqual({
      "discover-it-student-cash-back": students,
      "discover-it-student-chrome": students,
      "capital-one-savor-students": littleStudents,
      "capital-one-quicksilver-students": littleStudents,
      "chase-freedom-rise": less,
      "capital-one-platinum": little,
      "capital-one-platinum-secured": depositLine,
      "discover-it-secured-cash-back": depositLine,
      "chime-card": less,
    });
    // Student 7: missed payments, so only the cards for rebuilding are likely fits.
    expect(lines(damaged)).toEqual({
      "capital-one-platinum-secured": rebuilding,
      "discover-it-secured-cash-back": rebuilding,
      "chime-card": rebuilding,
    });
  });

  it("can reach every line, and each is one short sentence in the app's style", () => {
    const cards = [
      card("none"),
      card("none-students", "none", { studentsOnly: true }),
      card("limited", "limited"),
      card("limited-students", "limited", { studentsOnly: true }),
      card("established", "established"),
      card("established-students", "established", { studentsOnly: true }),
      card("rebuilding", "none", { okForRebuilding: true }),
      card("secured", "none", deposit),
      card("estimate", "none", { historyBasis: "estimate" }),
      card("estimate-no-check", "none", { historyBasis: "estimate", runsCreditCheck: false }),
    ];
    const reached = new Set<string>();
    for (const answers of [CORE_STUDENT, notSure, limited, established, damaged]) {
      for (const fit of complete(evaluateFit(answers, cards)).cards) {
        if (fit.tier === "likely_fit") reached.add(fit.reasons[0]);
      }
    }
    expect([...reached].sort()).toEqual(
      [
        "Made for rebuilding credit, which fits where you are.",
        "Made for people starting with no credit history, like you.",
        "Made for students starting with no credit history, like you.",
        "Made for people with no credit history, so you don’t need one.",
        "Made for students with no credit history, so you don’t need one.",
        "Made for people with a little credit history, like you.",
        "Made for students with a little credit history, like you.",
        "Made for people with an established credit history, like you.",
        "Made for students with an established credit history, like you.",
        "Made for students, like you.",
        "You can put down the deposit it needs.",
        "It asks for less credit history than you already have.",
        "It doesn’t check your credit to apply.",
        FALLBACK,
      ].sort(),
    );
    for (const line of reached) {
      expect(line.length).toBeLessThanOrEqual(70);
      expect(line).toMatch(/^[A-Z][^.]*\.$/);
      expect(line).not.toMatch(/[—–~']/);
      expect(line).not.toMatch(/approved|guarantee|will /i);
    }
  });
});

describe("fit tier rules: notes", () => {
  it("N1 marks a card that checks credit and has no preapproval tool", () => {
    expect(fitOf(CORE_STUDENT, card("a")).notes).toEqual([
      { id: "N1", text: "This card has no preapproval check, so applying is the only way to find out." },
    ]);
    expect(fitOf(CORE_STUDENT, card("b", "none", { preapprovalUrl: PREAPPROVAL })).notes).toEqual([]);
  });

  it("N2 marks a card with no credit check to apply, and never with N1", () => {
    expect(fitOf(CORE_STUDENT, card("c", "none", { runsCreditCheck: false })).notes).toEqual([
      { id: "N2", text: "This card has no credit check to apply." },
    ]);
  });

  it("puts notes on not yet cards too, without changing the tier", () => {
    const fit = fitOf({ ...CORE_STUDENT, student: false }, card("s", "none", { studentsOnly: true }));
    expect(fit.tier).toBe("not_yet");
    expect(fit.notes.map((note) => note.id)).toEqual(["N1"]);
  });
});

describe("fit tier rules: picking the recommended card (section 6)", () => {
  it("1. likely fit before stretch; not yet is never picked", () => {
    expect(pick(CORE_STUDENT, [card("a-stretch", "limited"), card("b-likely")])).toBe("b-likely");
    expect(pick(CORE_STUDENT, [card("a-notyet", "strong"), card("b-stretch", "limited")])).toBe("b-stretch");
    expect(pick(CORE_STUDENT, [card("only", "strong")])).toBeNull();
  });

  it("2. fewer cautions first", () => {
    const answers = { ...CORE_STUDENT, recentDenial: true };
    const cards = [card("a-two", "limited", { studentsOnly: true }), card("b-one")];
    expect(pick(answers, cards)).toBe("b-one");
  });

  it("3. after a recent denial, a secured or rebuilding card first", () => {
    const answers = { ...CORE_STUDENT, recentDenial: true };
    expect(pick(answers, [card("a-plain", "none", { studentsOnly: true }), card("b-rebuild", "none", { okForRebuilding: true })])).toBe("b-rebuild");
    expect(pick(answers, [card("a-plain"), card("b-secured", "none", { secured: true })])).toBe("b-secured");
    // Without a recent denial, unsecured wins at step 9 instead.
    expect(pick(CORE_STUDENT, [card("a-secured", "none", { secured: true }), card("b-plain")])).toBe("b-plain");
  });

  // v1.4 (Ben, 2026-11-26): step 3 only for no credit, damaged credit or not sure.
  it.each(["none", "damaged", "not_sure"] as const)("3 (v1.4). applies to a denied student whose standing is %s", (standing) => {
    const answers = { ...CORE_STUDENT, standing, recentDenial: true };
    // Same cautions on both (C2, and C3 for damaged), so only step 3 puts the secured card first.
    expect(pick(answers, [card("a-plain"), card("b-secured", "none", { secured: true })])).toBe("b-secured");
  });

  it.each(["limited", "established"] as const)("3 (v1.4). never applies to a denied student whose standing is %s", (standing) => {
    const answers = { ...CORE_STUDENT, standing, recentDenial: true };
    // Step 9 (unsecured first) decides instead, so the secured card is not first.
    expect(pick(answers, [card("a-secured", "none", { secured: true, okForRebuilding: true }), card("b-plain")])).toBe("b-plain");
    expect(pick(answers, [card("a-rebuild", "none", { okForRebuilding: true }), card("b-plain", "none", { studentsOnly: true })])).toBe("b-plain");
  });

  it("3 (v1.4). denialPrefersSecured, which the denial plan reads, is the same rule", () => {
    for (const standing of ["none", "limited", "established", "damaged", "not_sure"] as const) {
      const answers = { ...CORE_STUDENT, standing, recentDenial: true };
      const securedFirst = pick(answers, [card("a-plain"), card("b-secured", "none", { secured: true })]) === "b-secured";
      expect(denialPrefersSecured(standing), standing).toBe(securedFirst);
    }
  });

  it("3 (v1.4). on the real cards, a denied student who already has credit is not picked a secured card", () => {
    const secured = new Set(SECTION_7_CARDS.filter((rule) => rule.secured).map((rule) => rule.id));
    for (const standing of ["limited", "established"] as const) {
      const answers = { ...CORE_STUDENT, standing, recentDenial: true, ...(standing === "established" ? { under21: false } : {}) };
      const picked = pick(answers, SECTION_7_CARDS);
      expect(picked).not.toBeNull();
      expect(secured.has(picked as string)).toBe(false);
    }
    // Case 6 (no history, turned down) still picks the secured card.
    expect(pick({ ...CORE_STUDENT, recentDenial: true }, SECTION_7_CARDS)).toBe("capital-one-platinum-secured");
  });

  it("4. a history level the issuer publishes before an estimate or a decision", () => {
    expect(pick(CORE_STUDENT, [card("a-est", "none", { historyBasis: "estimate", studentsOnly: true }), card("b-pub")])).toBe("b-pub");
    expect(pick(CORE_STUDENT, [card("a-dec", "none", { historyBasis: "decision", studentsOnly: true }), card("b-pub")])).toBe("b-pub");
  });

  it("5. a students-only card first, for a student", () => {
    expect(pick(CORE_STUDENT, [card("a-general"), card("b-student", "none", { studentsOnly: true })])).toBe("b-student");
  });

  it("6. a card that asks for less credit history first", () => {
    const limitedStudent = { ...CORE_STUDENT, standing: "limited" } as const;
    expect(pick(limitedStudent, [card("a-limited", "limited"), card("b-none")])).toBe("b-none");
  });

  it("7. for the build_credit goal, a card with a stated upgrade path first", () => {
    const cards = [card("a-plain"), card("b-upgrade", "none", { conditions: ["graduation_review"] })];
    expect(pick({ ...CORE_STUDENT, goal: "build_credit" }, cards)).toBe("b-upgrade");
    expect(pick({ ...CORE_STUDENT, goal: "learn" }, cards)).toBe("a-plain");
    expect(pick(CORE_STUDENT, cards)).toBe("a-plain");
  });

  it("8. no annual fee first", () => {
    expect(pick(CORE_STUDENT, [card("a-fee", "none", { annualFeeCents: 3900 }), card("b-free", "none", { secured: true })])).toBe("b-free");
  });

  it("9. unsecured first", () => {
    expect(pick(CORE_STUDENT, [card("a-secured", "none", { secured: true }), card("b-unsecured")])).toBe("b-unsecured");
  });

  it("10 (v1.3). then the higher estimated year-one value, only when the student answered spending", () => {
    const cards = [card("a-low"), card("b-high")];
    expect(pick(CORE_STUDENT, cards, { "a-low": 3_000, "b-high": 9_000 })).toBe("b-high");
    // No spending answer: value plays no part.
    expect(pick(CORE_STUDENT, cards, null)).toBe("a-low");
    // A card with no rewards data counts as 0.
    expect(pick(CORE_STUDENT, cards, { "b-high": 1 })).toBe("b-high");
    expect(pick(CORE_STUDENT, cards, {})).toBe("a-low");
  });

  it("11. card ID as the last resort", () => {
    expect(pick(CORE_STUDENT, [card("b"), card("a")])).toBe("a");
    expect(pick(CORE_STUDENT, [card("b"), card("a")], { a: 500, b: 500 })).toBe("a");
  });

  describe("the steps run in the order the rules give", () => {
    const secured = { secured: true, depositMinCents: 4900, depositMaxCents: 20000 };
    const denied = { ...CORE_STUDENT, recentDenial: true };
    const limitedStudent = { ...CORE_STUDENT, standing: "limited" } as const;

    it("fewer cautions (2) before the recent-denial step (3)", () => {
      expect(pick(denied, [card("a-secured-limited", "limited", { ...secured, okForRebuilding: true }), card("b-plain")])).toBe("b-plain");
    });

    it("the recent-denial step (3) before published history (4)", () => {
      expect(pick(denied, [card("a-plain"), card("b-secured-est", "none", { ...secured, historyBasis: "estimate" })])).toBe("b-secured-est");
    });

    it("students-only (5) before less history needed (6)", () => {
      expect(pick(limitedStudent, [card("a-general-none"), card("b-student-limited", "limited", { studentsOnly: true })])).toBe("b-student-limited");
    });

    it("v1.5: the build-credit goal before the history fallback", () => {
      const cards = [card("a-none"), card("b-limited-upgrade", "limited", { conditions: ["graduation_review"] })];
      expect(pick({ ...limitedStudent, goal: "build_credit" }, cards)).toBe("b-limited-upgrade");
    });

    it("the goal (7) before no annual fee (8)", () => {
      const cards = [card("a-upgrade-fee", "none", { annualFeeCents: 3900, conditions: ["graduation_review"] }), card("b-free")];
      expect(pick({ ...CORE_STUDENT, goal: "build_credit" }, cards)).toBe("a-upgrade-fee");
    });

    it("fit, evidence, student focus, goal, fees and security still precede value", () => {
      const rich = { "a-rich": 900_000 };
      expect(pick(CORE_STUDENT, [card("a-rich", "limited"), card("b-likely")], rich)).toBe("b-likely");
      expect(pick(denied, [card("a-rich"), card("b-secured", "none", { ...secured, okForRebuilding: true })], rich)).toBe("b-secured");
      expect(pick(CORE_STUDENT, [card("a-rich", "none", { historyBasis: "estimate" }), card("b-pub")], rich)).toBe("b-pub");
      expect(pick(CORE_STUDENT, [card("a-rich"), card("b-student", "none", { studentsOnly: true })], rich)).toBe("b-student");
      expect(pick(limitedStudent, [card("a-rich", "limited"), card("b-none")], rich)).toBe("a-rich");
      expect(pick({ ...CORE_STUDENT, goal: "build_credit" }, [card("a-rich"), card("b-upgrade", "none", { conditions: ["graduation_review"] })], rich)).toBe("b-upgrade");
      expect(pick(CORE_STUDENT, [card("a-rich", "none", { annualFeeCents: 3900 }), card("b-free")], rich)).toBe("b-free");
      expect(pick(CORE_STUDENT, [card("a-rich", "none", { secured: true }), card("b-unsecured")], rich)).toBe("b-unsecured");
    });

    it("an estimate (4) ranks below a published level even for a student card (5)", () => {
      expect(pick(CORE_STUDENT, [card("a-est", "none", { historyBasis: "estimate", studentsOnly: true }), card("b-pub")])).toBe("b-pub");
    });
  });

  it("ranks every likely fit and stretch in pick order, and never a not yet card", () => {
    const result = complete(evaluateFit(CORE_STUDENT, [card("c-stretch", "limited"), card("a-notyet", "strong"), card("b-likely"), card("d-likely")]));
    expect(result.ranking).toEqual(["b-likely", "d-likely", "c-stretch"]);
    expect(result.recommendedCardId).toBe("b-likely");
    expect(complete(evaluateFit(CORE_STUDENT, [card("only", "strong")])).ranking).toEqual([]);
  });

  it("ranks the same whatever order the cards come in, with or without values", () => {
    const reversed = [...SECTION_7_CARDS].reverse();
    const values = Object.fromEntries(SECTION_7_CARDS.map((rule, index) => [rule.id, (index % 4) * 1_000]));
    for (const student of SECTION_7_STUDENTS) {
      for (const given of [null, values]) {
        expect(complete(evaluateFit(student.answers, reversed, given)).ranking).toEqual(
          complete(evaluateFit(student.answers, SECTION_7_CARDS, given)).ranking,
        );
      }
    }
  });

  it("picks the same card whatever order the cards come in", () => {
    const reversed = [...SECTION_7_CARDS].reverse();
    for (const student of SECTION_7_STUDENTS) {
      expect(pick(student.answers, reversed)).toBe(pick(student.answers, SECTION_7_CARDS));
    }
  });

  it("does not change the cards or answers it is given", () => {
    const cards = structuredClone(SECTION_7_CARDS);
    const answers = { ...CORE_STUDENT, goal: "build_credit" } as const;
    const answersCopy = structuredClone(answers);
    evaluateFit(answers, cards);
    expect(cards).toEqual(SECTION_7_CARDS);
    expect(answers).toEqual(answersCopy);
  });
});

describe("fit tier rules: input that skipped the schema check", () => {
  // The types forbid these values. They are forced here on purpose, to show
  // that a bad value is reported as missing and never becomes a likely fit.
  it.each([
    ["standing", { standing: "unknown" }],
    ["standing", { standing: null }],
    ["incomeBand", { incomeBand: null }],
    ["incomeBand", { incomeBand: "lots" }],
    ["under21", { under21: null }],
    ["under21", { under21: "yes" }],
    ["student", { student: null }],
    ["recentDenial", { recentDenial: "no" }],
    ["canDeposit", { canDeposit: null }],
    ["standing", { standing: "constructor" }],
  ])("treats a bad %s as missing", (key, bad) => {
    const answers = { ...CORE_STUDENT, ...bad } as unknown as RuleAnswers;
    expect(evaluateFit(answers, SECTION_7_CARDS)).toMatchObject({ status: "incomplete", missing: [key] });
  });

  it("ignores a goal that is not a real choice", () => {
    const cards = [card("a-plain"), card("b-upgrade", "none", { conditions: ["graduation_review"] })];
    expect(pick({ ...CORE_STUDENT, goal: "toString" } as unknown as RuleAnswers, cards)).toBe("a-plain");
  });
});

// Every word a deal's field could plausibly be named with, matched against
// every field of RuleCard (the only card fields the rules can read), in any case.
type PartnerWord = "referral" | "partner" | "payout" | "affiliate" | "commission" | "bounty" | "sponsor" | "paid" | "apply";
type PartnerFields = Extract<Lowercase<keyof RuleCard & string>, `${string}${PartnerWord}${string}`>;

// D10 (rank-blind links): partner and payout data are kept apart from card
// facts, and nothing a referral deal could set may change the order. Every
// answer combination is ranked on the real catalog three ways: as it is, with
// every referral field stripped, and with referral fields filled with random
// values, plus made-up payout fields. The ranking must be the same each time.
// lib/results/rank-blind.test.ts runs the same through the screen and the save.
describe("fit tier rules: ranking is blind to referral and payout data (D10)", () => {
  it("reads no field whose name is about a referral, a partner or a payout", () => {
    // Checked by the compiler on RuleCard itself (npm run check type-checks
    // tests): a field named like this makes the line below a type error.
    const none: PartnerFields extends never ? true : false = true;
    expect(none).toBe(true);
  });

  const catalog = listCards();
  const stripped = withoutReferralData(catalog);
  const randomised = withRandomReferralData(catalog);

  it("ranks every answer combination the same with referral data stripped or randomised", () => {
    const values = Object.fromEntries(catalog.map((entry, index) => [entry.id, (index * 7_919) % 20_000]));
    expect(ALL_RULE_ANSWERS).toHaveLength(1_600);
    for (const answers of ALL_RULE_ANSWERS) {
      for (const given of [null, values]) {
        const base = complete(evaluateFit(answers, catalog, given));
        for (const variant of [stripped, randomised]) {
          const other = complete(evaluateFit(answers, variant, given));
          expect(other.ranking).toEqual(base.ranking);
          expect(other.cards).toEqual(base.cards);
        }
      }
    }
  });
});
